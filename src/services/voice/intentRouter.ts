import { getCollegeConfig } from "@/config";
import {
  getAttendanceSummary,
  getDaywiseRegisterSummary,
  getSubjectAttendance,
  projectEndOfDay,
  simulateSkip,
} from "@/services/attendance/attendanceService";
import { listMenuItems, queryItemPrice } from "@/services/canteen/canteenService";
import {
  findClubByQuery,
  getClubById,
  listClubs,
  updateClubProfile,
} from "@/services/clubs/clubService";
import {
  createHierarchyRequest,
  decideHierarchyRequest,
  findRequestByQuery,
  isOfficialHierarchyRole,
  listHierarchyRequests,
} from "@/services/hierarchy/hierarchyService";
import {
  findShortestPath,
  navigateToNextClass,
  resolveLocation,
} from "@/services/navigation/navigationService";
import { getNextClass, getNextFreePeriod, getStaffTimetable } from "@/services/timetable/mockTimetable";
import type { LanguageStyle, SubjectAttendance, SupportedLanguage, UserProfile } from "@/types/campus";
import { detectResponseLanguage } from "./languageDetector";
import {
  answerGeneralQueryWithSarvamLLM,
  parseIntentWithSarvamLLM,
  translateClubPitchToEnglish,
} from "./sarvamClient";

export interface VoiceQueryInput {
  transcript: string;
  saarasLanguageCode?: string | null;
  profile: UserProfile;
  atClock?: string;
}

export interface VoiceQueryResponse {
  intent: string;
  replyText: string;
  ttsLanguage: SupportedLanguage;
  languageStyle: LanguageStyle;
  languageLabel: string;
  usedLlmParser: boolean;
  logicMs: number;
  cardData?: Record<string, unknown>;
}

const TELUGU_ORDINAL_MAP: Record<string, number> = {
  "మొదటి": 1, "ఒకటవ": 1, "first": 1, "1st": 1,
  "రెండవ": 2, "రెండు": 2, "second": 2, "2nd": 2,
  "మూడవ": 3, "మూడు": 3, "third": 3, "3rd": 3,
  "నాల్గవ": 4, "నాలుగవ": 4, "fourth": 4, "4th": 4,
  "ఐదవ": 5, "ఐదు": 5, "fifth": 5, "5th": 5,
  "ఆరవ": 6, "ఆరు": 6, "sixth": 6, "6th": 6,
  "ఏడవ": 7, "ఏడు": 7, "seventh": 7, "7th": 7,
  "ఎనిమిదవ": 8, "ఎనిమిది": 8, "eighth": 8, "8th": 8,
};

function extractPeriodsFromText(text: string): number[] {
  const lower = text.toLowerCase();
  const periods = new Set<number>();

  // Match patterns like "p6", "p7", "6th", "7th", "6 and 7", "period 6"
  for (const m of lower.matchAll(/\bp([1-8])\b/g)) {
    periods.add(parseInt(m[1], 10));
  }
  for (const m of lower.matchAll(/\b([1-8])(?:st|nd|rd|th)?\b(?=\s*(?:and|&|,|or|period|periods|పీరియడ్|పీరియడ్లు))/g)) {
    periods.add(parseInt(m[1], 10));
  }
  for (const m of lower.matchAll(/(?:period|periods|పీరియడ్)\s*([1-8])/g)) {
    periods.add(parseInt(m[1], 10));
  }
  for (const m of lower.matchAll(/\b([1-8])(?:st|nd|rd|th)\b/g)) {
    periods.add(parseInt(m[1], 10));
  }
  for (const [word, num] of Object.entries(TELUGU_ORDINAL_MAP)) {
    if (lower.includes(word) && /(period|skip|bunk|miss|పీరియడ్|మానేస్తే|చేస్తే)/i.test(lower)) {
      periods.add(num);
    }
  }

  return [...periods].sort((a, b) => a - b);
}

function extractLocationPair(collegeId: string, text: string): {
  fromLocation: string | null;
  toLocation: string | null;
} {
  const config = getCollegeConfig(collegeId);
  const nodes = config.campusGraph.nodes;
  const lower = text.toLowerCase();
  const hits: Array<{ nodeId: string; index: number; length: number; priority: number }> = [];

  // 1. Direct room-code regex matches first (e.g., "A-23", "A 23", "a23", "AB-04", "G-02", "B-21(A)")
  const roomRegex = /\b(ab|ef|g|[a-f])\s*-?\s*(0?[2-4]|[2-4][1-4])(?:\s*\(?([ab])\)?)?\b/gi;
  for (const m of lower.matchAll(roomRegex)) {
    const rawCode = `${m[1]}${m[2]}${m[3] || ""}`.toLowerCase();
    const matchedNode = nodes.find((n) => {
      if (!n.roomCode) return false;
      const rcClean = n.roomCode.replace(/\s*\(.*?\)/g, "").replace(/[^a-z0-9]/gi, "").toLowerCase();
      const rcFull = n.roomCode.replace(/[^a-z0-9]/gi, "").toLowerCase();
      return rcClean === rawCode || rcFull === rawCode || n.aliases.some((a) => a.replace(/[^a-z0-9]/gi, "").toLowerCase() === rawCode);
    });
    if (matchedNode) {
      hits.push({
        nodeId: matchedNode.id,
        index: m.index ?? 0,
        length: m[0].length,
        priority: 100 + m[0].length,
      });
    }
  }

  // 2. Named campus/room aliases (longest match first, word-boundary safe)
  for (const node of nodes) {
    const terms = [node.name, node.teName, ...node.aliases]
      .filter((t) => t.length >= 3)
      .sort((a, b) => b.length - a.length);
    for (const term of terms) {
      const escaped = term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const isAscii = /^[a-z0-9\s\-()/]+$/i.test(term);
      const re = isAscii ? new RegExp(`(^|\\b)${escaped}($|\\b)`, "i") : new RegExp(escaped, "i");
      const m = lower.match(re);
      if (m && m.index !== undefined) {
        hits.push({
          nodeId: node.id,
          index: m.index,
          length: term.length,
          priority: term.length,
        });
        break;
      }
    }
  }

  // Keep highest-priority non-overlapping spans sorted left-to-right
  hits.sort((a, b) => b.priority - a.priority || a.index - b.index);
  const nonOverlapping: typeof hits = [];
  for (const h of hits) {
    const overlaps = nonOverlapping.some(
      (u) => !(h.index + h.length <= u.index || u.index + u.length <= h.index)
    );
    if (!overlaps && !nonOverlapping.some((u) => u.nodeId === h.nodeId)) {
      nonOverlapping.push(h);
    }
  }
  nonOverlapping.sort((a, b) => a.index - b.index);

  if (nonOverlapping.length >= 2) {
    const h0 = nonOverlapping[0];
    const h1 = nonOverlapping[1];
    const beforeH0 = lower.slice(Math.max(0, h0.index - 22), h0.index);
    const beforeH1 = lower.slice(Math.max(0, h1.index - 22), h1.index);
    const afterH1 = lower.slice(h1.index + h1.length, h1.index + h1.length + 22);
    const h1IsOrigin =
      /\b(?:from|starting\s+at|starting\s+from)\s*$/i.test(beforeH1) ||
      /^\s*(?:నుండి|nundi|నుంచి|nunchi|దగ్గర\s+నుండి)/i.test(afterH1);
    const h0IsOrigin = /\b(?:from|starting\s+at|starting\s+from)\s*$/i.test(beforeH0);

    if (h1IsOrigin && !h0IsOrigin) {
      return {
        fromLocation: h1.nodeId,
        toLocation: h0.nodeId,
      };
    }
    return {
      fromLocation: h0.nodeId,
      toLocation: h1.nodeId,
    };
  }
  if (nonOverlapping.length === 1) {
    const isOriginCue = /(ఇక్కడ ఉన్నాను|ikkada unnanu|లో ఉన్నాను|lo unnanu|here at|i am at|i am in|i am near|దగ్గర ఉన్నాను|daggara unnanu|from\s)/i.test(
      lower
    );
    if (isOriginCue && /(next class|నెక్స్ట్ క్లాస్|తర్వాత క్లాస్)/i.test(lower)) {
      return { fromLocation: nonOverlapping[0].nodeId, toLocation: null };
    }
    return { fromLocation: null, toLocation: nonOverlapping[0].nodeId };
  }
  return { fromLocation: null, toLocation: null };
}

function extractCanteenQuery(collegeId: string, text: string): string {
  const items = listMenuItems(collegeId);
  const lower = text.toLowerCase();

  for (const item of items) {
    const terms = [item.itemName, ...(item.aliases || [])];
    for (const t of terms) {
      if (lower.includes(t.toLowerCase())) {
        return t;
      }
    }
  }

  // Strip common price question words to isolate food name
  return lower
    .replace(/(ఎంత|ఎంతకి|entha|cost|price|rate|how much|is|the|canteen|లో|lo|లోపల|daggara|undi|undhi|\?)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractSubjectMention(collegeId: string, text: string): string | null {
  const config = getCollegeConfig(collegeId);
  const lower = text.toLowerCase();

  for (const [subj, aliases] of Object.entries(config.attendance.subjectAliases || {})) {
    const allTerms = [subj, ...aliases].sort((a, b) => b.length - a.length);
    for (const term of allTerms) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(^|\\s|[^a-z0-9])${escaped}($|\\s|[^a-z0-9])`, "i");
      if (re.test(lower)) {
        return subj;
      }
    }
  }
  return null;
}

function isAskingAboutSkips(transcript: string): boolean {
  return /(skip|bunk|safe\s*skip|మానేయొచ్చు|వదిలేయొచ్చు|స్కిప్|బంక్)/i.test(transcript);
}

function formatLowSubjectsAlert(
  lowSubjects: SubjectAttendance[],
  style: LanguageStyle
): string {
  if (!lowSubjects || lowSubjects.length === 0) return "";
  const topTwo = lowSubjects.slice(0, 2);
  const listStr = topTwo
    .map((s) => `${s.name} (${s.percentage.toFixed(1)}%, ${s.mustAttend} classes needed)`)
    .join(", ");

  if (style === "en") {
    return ` Alert: ${
      lowSubjects.length === 1 ? "one subject is" : `${lowSubjects.length} subjects are`
    } below 75% — ${listStr}.`;
  }
  return ` జాగ్రత్త: ${
    lowSubjects.length === 1
      ? "ఒక subject 75% కంటే తక్కువగా ఉంది"
      : `${lowSubjects.length} subjects 75% కంటే తక్కువగా ఉన్నాయి`
  } — ${listStr}.`;
}

function extractRollFromText(collegeId: string, text: string): string | null {
  const config = getCollegeConfig(collegeId);
  const cleaned = text.replace(/\s+/g, "").toUpperCase();
  const re = new RegExp(config.attendance.rollFormatRegex.replace(/^\^|\$$/g, ""), "i");
  const m = cleaned.match(re);
  return m ? m[0].toUpperCase() : null;
}

function formatDirectionsSentences(
  steps: Array<{ instructionEn: string; instructionTe: string }>,
  isEn: boolean
): string {
  return steps
    .map((s) => (isEn ? s.instructionEn : s.instructionTe).trim())
    .filter(Boolean)
    .join(" ");
}

function deterministicParse(collegeId: string, text: string, role: UserProfile["role"]) {
  const lower = text.toLowerCase().trim();

  // 1. Combined navigation + next class: "ఇక్కడ ఉన్నాను X దగ్గర, next class ఎక్కడ"
  const mentionsNextClass = /(next\s*class|నెక్స్ట్\s*క్లాస్|తర్వాత\s*క్లాస్|తరువాత\s*క్లాస్|which\s*class\s*do\s*i\s*have\s*next)/i.test(
    lower
  );
  const mentionsHere = /(ఇక్కడ ఉన్నాను|ikkada\s*unnanu|daggara\s*unnanu|దగ్గర|i\s*am\s*at|i'm\s*at|i\s*am\s*near|from\s)/i.test(
    lower
  );
  const locPair = extractLocationPair(collegeId, text);

  if (mentionsNextClass && (mentionsHere || locPair.fromLocation)) {
    return {
      intent: "navigate_next_class",
      fromLocation: locPair.fromLocation || locPair.toLocation || "main-gate",
    };
  }

  // 2. Staff next free period / schedule
  if (/(free\s*period|ఖాళీ\s*పీరియడ్|ఖాళీగా|khali|free\s*time)/i.test(lower)) {
    return { intent: "next_free_period" };
  }
  if (/(my\s*schedule|today\s*schedule|నా\s*క్లాసులు|నా\s*టైమ్\s*టేబుల్|timetable|time\s*table)/i.test(lower)) {
    return { intent: role === "staff" ? "staff_schedule" : "student_timetable" };
  }

  // 3. Next class standalone
  if (mentionsNextClass) {
    return { intent: "next_class" };
  }

  // 3.4 IAN Institutional Hierarchy Workflow (Requests, Approvals, Escalation)
  const isOfficial = isOfficialHierarchyRole(role);
  if (
    isOfficial &&
    (/\b(approve|forward|escalate|reject|request\s+changes|changes\s+requested)\b|(?:ఆమోదించు|ఫార్వర్డ్|రిజెక్ట్|పంపించు|pampinchu)/i.test(
      lower
    ) ||
      /(?:deputy\s*hod|hod)\s*(?:కి|ki)/i.test(lower))
  ) {
    let decision: "approve" | "forward" | "changes" | "reject" = "approve";
    if (/(forward|escalate|ఫార్వర్డ్|పంపించు|pampinchu|deputy\s*hod|hod\s*(?:కి|ki))/i.test(lower)) decision = "forward";
    else if (/(changes|revise|revision|మార్పులు)/i.test(lower)) decision = "changes";
    else if (/(reject|decline|రిజెక్ట్)/i.test(lower)) decision = "reject";

    const idMatch = text.match(/\bian-[a-z0-9-]+/i);
    const reasonMatch = text.match(/(?:because|reason|remark|due\s+to|note)\s*[:\-]?\s*(.+)$/i);
    return {
      intent: "hierarchy_decide",
      decision,
      requestId: idMatch ? idMatch[0].toUpperCase() : undefined,
      remark: reasonMatch?.[1]?.trim(),
    };
  }

  if (
    /(?:\bian-[a-z0-9-]+|approval\s*status|request\s*status|my\s*requests?|pending\s*(?:approvals?|requests?)|hierarch(?:y|ical)|workflow\s*status|ian\s*mode|approvals?\s*(?:queue|list|ఏమున్నాయి)|నా\s*రిక్వెస్ట్|ఏమైంది|అప్రూవల్)/i.test(
      lower
    )
  ) {
    return { intent: "hierarchy_status" };
  }

  if (
    /(submit\s+(?:a\s+)?request|apply\s+(?:for\s+)?(?:on-?duty|od|medical\s+leave|leave|permission)|request\s+(?:.*?\b)?(?:on-?duty|od|leave|permission|approval|venue)|(?:need|want)\s+permission\s+for|draft\s+(?:a\s+)?(?:leave|permission)?\s*letter|(?:on-?duty|medical\s+leave|sick\s+leave|leave|permission)\s*(?:kavali|pettali|కావాలి|పెట్టాలి|పంపించు)|hackathon\s+(?:permission|request|approval)|permission\s+(?:letter|request)|లీవ్\s*(?:అప్లై|రిక్వెస్ట్|కావాలి|పెట్టాలి)|సెలవు\s*(?:కావాలి|పెట్టాలి)|పర్మిషన్\s*(?:అప్లై|కావాలి|పంపించు)|రిక్వెస్ట్\s*పంపించు)/i.test(
      lower
    ) &&
    !/attendance|అటెండెన్స్|skip|bunk/i.test(lower)
  ) {
    return { intent: "hierarchy_submit" };
  }

  // 3.5 Campus Clubs (Club Leader Voice Update + Student Club Listing / Info)
  const matchedClub = findClubByQuery(collegeId, text);
  const mentionsClubs =
    /(?:\bclubs?\b|క్లబ్|క్లబ్స్|క్లబ్బులు|join\s+a\s+club|extracurricular|student\s+club)/i.test(
      lower
    );

  if (role === "club_leader") {
    const explicitUpdatePayloadMatch = text.match(
      /^(?:update\s+(?:my\s+)?club(?:\s+announcement|\s+info|\s+pitch)?|announce(?:ment)?(?:\s+for\s+my\s+club)?|tell\s+students\s+about\s+my\s+club|మా\s*క్లబ్\s*(?:అప్డేట్|గురించి\s*చెప్పు))(?:\s*[:\-]\s*(.+))$/i
    );
    if (explicitUpdatePayloadMatch && explicitUpdatePayloadMatch[1]?.trim()) {
      return {
        intent: "club_update",
        clubPitchText: explicitUpdatePayloadMatch[1].trim(),
      };
    }
    if (
      /^(?:our\s+club\b|my\s+club\b|we\s+(?:meet|are\s+hosting|conduct|organize|welcome)|మా\s*క్లబ్\s*లో)/i.test(
        lower
      ) &&
      text.trim().split(/\s+/).length >= 5
    ) {
      return {
        intent: "club_update",
        clubPitchText: text.trim(),
      };
    }
    if (
      /(tell\s+about\s+my\s+club|my\s+club\s+(?:info|details|pitch)|read\s+my\s+club|మా\s*క్లబ్\s*గురించి)/i.test(
        lower
      )
    ) {
      return {
        intent: "club_info",
        clubQuery: "my_club",
      };
    }
  }

  const isNavLike =
    /(ఎక్కడ\s*ఉంది|ఎక్కడ\s*undi|ekkada\s*undi|ekkada|where\s*is|how\s*to\s*reach|how\s*to\s*go|directions|navigate|route|guide|దారి|ఎలా\s*వెళ్ళాలి)/i.test(
      lower
    );

  if (matchedClub) {
    return {
      intent: "club_info",
      clubId: matchedClub.id,
      includeRoute: isNavLike,
      fromLocation: locPair.fromLocation || "main-gate",
    };
  }

  if (mentionsClubs) {
    return { intent: "club_list" };
  }

  // 4. Campus / Floor Navigation
  const isNavQuery =
    /(ఎక్కడ\s*ఉంది|ఎక్కడ\s*undi|ekkada\s*undi|ekkada|where\s*is|which\s*floor|ఏ\s*ఫ్లోర్|how\s*to\s*reach|how\s*to\s*go|how\s*to\s*get|way\s*to|directions|guide|take\s*me|bring\s*me|show\s*(?:me\s*)?(?:the\s*)?(?:way|path|route)|navigate|route|దారి|ఎలా\s*వెళ్ళాలి|ela\s*vellali|from\s+.+\s+to\s+)/i.test(
      lower
    ) && !mentionsNextClass;

  if (isNavQuery) {
    if (locPair.fromLocation || locPair.toLocation) {
      return {
        intent: "navigate",
        fromLocation: locPair.fromLocation || "main-gate",
        toLocation: locPair.toLocation || locPair.fromLocation,
      };
    }
    return {
      intent: "navigate",
      fromLocation: "main-gate",
      toLocation: "",
    };
  }

  // 5. Canteen Price Query
  const canteenItems = listMenuItems(collegeId);
  const matchedFood = canteenItems.some((item) =>
    [item.itemName, ...(item.aliases || [])].some((t) =>
      lower.includes(t.toLowerCase())
    )
  );
  if (
    matchedFood ||
    /(canteen|క్యాంటీన్|biryani|బిర్యానీ|dosa|దోశ|chai|టీ|tea|coffee|idli|meals|samosa|puff|fried\s*rice|cheaper|price|ఎంత)/i.test(
      lower
    ) &&
      !/(attendance|అటెండెన్స్|period|పీరియడ్|skip|bunk|miss)/i.test(lower)
  ) {
    return {
      intent: "canteen_price",
      canteenItem: extractCanteenQuery(collegeId, text),
    };
  }

  // 6. Daywise register ("ఈ వారం ఎన్ని periods miss అయ్యాను" / "missed this week" / "today periods")
  if (
    /(ఈ\s*వారం|ee\s*vaaram|this\s*week|last\s*week|నిన్న|yesterday|ఈ\s*రోజు\s*ఎన్ని|today\s*periods|register|ఎన్ని\s*periods?\s*miss|how\s*many\s*periods?\s*(did\s*i\s*)?miss|miss\s*అయ్యాను|absent)/i.test(
      lower
    ) &&
    !/(skip|bunk|రేపు|tomorrow|రాకపోతే|చేస్తే|would|will\s*my\s*attendance)/i.test(lower)
  ) {
    let registerScope = "this_week";
    if (/(నిన్న|yesterday)/i.test(lower)) registerScope = "yesterday";
    else if (/(ఈ\s*రోజు|today|ivaala|eroju)/i.test(lower)) registerScope = "today";
    return { intent: "attendance_register", registerScope };
  }

  // 7. What-if skip specific periods ("6th and 7th period skip చేస్తే?")
  const specificPeriods = extractPeriodsFromText(text);
  const isSimCue =
    /(skip|bunk|miss|రాకపోతే|మానేస్తే|చేస్తే|chesthe|cheste|don't\s*attend|dont\s*attend|if\s*i|leave|అయితే|ఉంటుంది|untundi)/i.test(
      lower
    );

  if (specificPeriods.length > 0 && isSimCue) {
    return { intent: "attendance_simulate_periods", periods: specificPeriods };
  }

  // 8. What-if skip tomorrow / N days ("attendance ఎంత ఉంటుంది నేను రేపు రాకపోతే")
  if (
    /(రేపు|repu|tomorrow|ఎల్లుండి|ellundi|day\s*after|leave|రాకపోతే|rakapothe|don't\s*attend|dont\s*attend|absent\s*tomorrow|skip\s*\d+\s*day)/i.test(
      lower
    )
  ) {
    const dayCountMatch = lower.match(/\b([1-7])\s*(days?|రోజులు)/i);
    const missDays = /(ఎల్లుండి|ellundi)/i.test(lower)
      ? 2
      : dayCountMatch
        ? parseInt(dayCountMatch[1], 10)
        : 1;
    return { intent: "attendance_simulate_days", missDays };
  }

  // Generic upcoming period count e.g. "if I skip 3 classes"
  const countMatch = lower.match(/(?:skip|miss|bunk)\s+([1-9]\d?)\s*(?:period|periods|class|classes|పీరియడ్లు)/i);
  if (countMatch) {
    return {
      intent: "attendance_simulate_count",
      upcomingPeriodsCount: parseInt(countMatch[1], 10),
    };
  }

  // 9. End of day projection
  if (/(end\s*of\s*(?:the\s*)?day|eod|సాయంత్రం|ఈ\s*రోజు\s*చివరికి)/i.test(lower)) {
    return { intent: "attendance_eod" };
  }

  // 10. Low / Below 75% subjects query
  if (/(below\s*75|75\s*కంటే\s*తక్కువ|low\s*subject|shortage|risk|danger|detain|తక్కువ\s*ఉన్న)/i.test(lower)) {
    return { intent: "attendance_low_subjects" };
  }

  // 11. Specific Subject Attendance
  const subj = extractSubjectMention(collegeId, text);
  if (subj && /(attendance|అటెండెన్స్|percent|percentage|ఎంత|skip|classes|status)/i.test(lower)) {
    return { intent: "attendance_subject", subject: subj };
  }

  // 12. Overall Attendance & Safe Skip Count
  if (
    /(attendance|అటెండెన్స్|percent|percentage|safe\s*skip|can\s*i\s*skip|can\s+skip|bunk|skip\s*chey|ఎన్ని\s*skip|ఎంత\s*ఉంది|standing)/i.test(
      lower
    )
  ) {
    return { intent: "attendance_summary" };
  }

  return null;
}

export async function handleVoiceQuery({
  transcript,
  saarasLanguageCode,
  profile,
  atClock,
}: VoiceQueryInput): Promise<VoiceQueryResponse> {
  const started = Date.now();
  const collegeId = profile.collegeId;
  const config = getCollegeConfig(collegeId);
  const lang = detectResponseLanguage(transcript, saarasLanguageCode);
  const isEn = lang.style === "en";

  let parsed = deterministicParse(collegeId, transcript, profile.role);
  let usedLlmParser = false;

  if (!parsed) {
    const llmResult = await parseIntentWithSarvamLLM({
      transcript,
      role: profile.role,
      knownSubjects: Object.keys(config.attendance.subjectAliases || {}),
      knownLocations: config.campusGraph.nodes.map((n) => n.id),
      knownCanteenItems: listMenuItems(collegeId).map((i) => i.itemName),
    });
    if (llmResult && llmResult.intent && llmResult.intent !== "unknown") {
      usedLlmParser = true;
      parsed = llmResult as ReturnType<typeof deterministicParse>;
    }
  }

  // Resolve target student roll (student uses own profile.id; staff can specify a roll in query)
  const mentionedRoll = extractRollFromText(collegeId, transcript);
  const targetRoll =
    profile.role === "student" ? profile.id : mentionedRoll || null;

  const intent = parsed?.intent || "unknown";

  try {
    // ── ATTENDANCE HANDLERS ────────────────────────────────────────────────
    if (intent.startsWith("attendance_")) {
      if (!targetRoll) {
        const msg = isEn
          ? "Please sign in as a student or mention a valid student roll number to check attendance."
          : "దయచేసి student roll number తో login అవ్వండి లేదా roll number చెప్పండి.";
        return {
          intent,
          replyText: msg,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
        };
      }

      if (intent === "attendance_summary") {
        const summary = await getAttendanceSummary(collegeId, targetRoll);
        const alert = formatLowSubjectsAlert(summary.lowSubjects, lang.style);
        const skipInfo = summary.safeSkip;
        const askedAboutSkip = isAskingAboutSkips(transcript);

        let core: string;
        if (isEn) {
          if (!skipInfo.isSafe) {
            core = `${summary.studentName}, your overall attendance is ${summary.overall.percentage}% (${summary.overall.attended} out of ${summary.overall.total}). You need to attend the next ${skipInfo.count} periods consecutively to reach 75%.`;
          } else if (askedAboutSkip) {
            core = `You can safely skip ${skipInfo.count} periods — about ${skipInfo.days} days and ${skipInfo.remainderPeriods} periods — before dropping under 75% (currently ${summary.overall.percentage}%).`;
          } else {
            core = `Your overall attendance is ${summary.overall.percentage}% (${summary.overall.attended} out of ${summary.overall.total} periods).`;
          }
        } else {
          if (!skipInfo.isSafe) {
            core = `మీ overall attendance ${summary.overall.percentage}% ఉంది (${summary.overall.attended}/${summary.overall.total}). 75% రావడానికి వరుసగా ${skipInfo.count} periods attend అవ్వాలి.`;
          } else if (askedAboutSkip) {
            core = `75% కంటే తగ్గకుండా మీరు ఇంకా ${skipInfo.count} periods — దాదాపు ${skipInfo.days} ${skipInfo.days === 1 ? "రోజు" : "రోజులు"} ${skipInfo.remainderPeriods} periods — skip చేయొచ్చు (ప్రస్తుతం ${summary.overall.percentage}%).`;
          } else {
            core = `మీ overall attendance ${summary.overall.percentage}% ఉంది (${summary.overall.attended}/${summary.overall.total} periods).`;
          }
        }

        return {
          intent,
          replyText: core + alert,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
          cardData: { type: "attendance_summary", summary },
        };
      }

      if (intent === "attendance_low_subjects") {
        const summary = await getAttendanceSummary(collegeId, targetRoll);
        let replyText: string;
        if (summary.lowSubjects.length === 0) {
          replyText = isEn
            ? `Great news! All of your subjects are safely at or above 75%. Your overall attendance is ${summary.overall.percentage}%.`
            : `గుడ్ న్యూస్! మీ subjects అన్నీ 75% లేదా అంతకంటే ఎక్కువగానే ఉన్నాయి. మీ overall attendance ${summary.overall.percentage}%.`;
        } else {
          const list = summary.lowSubjects
            .map((s) => `${s.name} ${s.percentage.toFixed(1)}% (need ${s.mustAttend})`)
            .join(", ");
          replyText = isEn
            ? `You have ${summary.lowSubjects.length} subject${summary.lowSubjects.length > 1 ? "s" : ""} below 75%: ${list}.`
            : `మీకు ${summary.lowSubjects.length} subjects 75% కంటే తక్కువగా ఉన్నాయి: ${list}.`;
        }
        return {
          intent,
          replyText,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
          cardData: { type: "attendance_summary", summary },
        };
      }

      if (intent === "attendance_subject") {
        const subjQuery = (parsed as { subject?: string }).subject || "";
        const { record, matchedSubject, lowSubjects } = await getSubjectAttendance(
          collegeId,
          targetRoll,
          subjQuery
        );
        const alert = formatLowSubjectsAlert(lowSubjects, lang.style);

        if (!matchedSubject) {
          const msg = isEn
            ? `I couldn't find a subject matching "${subjQuery}". Your overall attendance is ${record.overall.percentage}%.`
            : `"${subjQuery}" అనే subject కనపడలేదు. మీ overall attendance ${record.overall.percentage}% ఉంది.`;
          return {
            intent,
            replyText: msg + alert,
            ttsLanguage: lang.ttsLanguage,
            languageStyle: lang.style,
            languageLabel: lang.label,
            usedLlmParser,
            logicMs: Date.now() - started,
            cardData: { type: "attendance_summary", summary: record },
          };
        }

        const askedAboutSkip = isAskingAboutSkips(transcript);
        const core = isEn
          ? `In ${matchedSubject.name}, your attendance is ${matchedSubject.percentage}% (${matchedSubject.attended} out of ${matchedSubject.total} classes).${
              matchedSubject.total === 0
                ? " No classes held yet."
                : matchedSubject.percentage >= 75
                  ? askedAboutSkip
                    ? ` You can skip ${matchedSubject.canSkip} classes.`
                    : ""
                  : ` You must attend ${matchedSubject.mustAttend} more classes to reach 75%.`
            }`
          : `${matchedSubject.name} లో మీ attendance ${matchedSubject.percentage}% ఉంది (${matchedSubject.attended}/${matchedSubject.total}).${
              matchedSubject.total === 0
                ? " ఇంకా classes జరగలేదు."
                : matchedSubject.percentage >= 75
                  ? askedAboutSkip
                    ? ` మీరు ${matchedSubject.canSkip} classes skip చేయొచ్చు.`
                    : ""
                  : ` 75% రావడానికి మీరు ఇంకా ${matchedSubject.mustAttend} classes attend అవ్వాలి.`
            }`;

        // Avoid repeating alert if the ONLY low subject is already the subject we just reported
        const remainingLow = lowSubjects.filter((s) => s.name !== matchedSubject.name);
        const extraAlert = formatLowSubjectsAlert(remainingLow, lang.style);

        return {
          intent,
          replyText: core + extraAlert,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
          cardData: { type: "subject_attendance", subject: matchedSubject, summary: record },
        };
      }

      if (
        intent === "attendance_simulate_periods" ||
        intent === "attendance_simulate_days" ||
        intent === "attendance_simulate_count"
      ) {
        const sim = await simulateSkip(collegeId, targetRoll, {
          periods: (parsed as { periods?: number[] }).periods,
          missDays: (parsed as { missDays?: number }).missDays,
          upcomingPeriodsCount: (parsed as { upcomingPeriodsCount?: number }).upcomingPeriodsCount,
        });
        const alert = formatLowSubjectsAlert(sim.lowSubjects, lang.style);

        let core: string;
        if (sim.isHolidayOrSunday) {
          core = isEn
            ? `Good news! Tomorrow (${sim.targetDateIso}) is a ${sim.holidayReason}, so your attendance will stay at ${sim.before.percentage}%.`
            : `టెన్షన్ లేదు! రేపు (${sim.targetDateIso}) ${sim.holidayReason} కనుక మీ attendance ${sim.before.percentage}% దగ్గరే ఉంటుంది, తగ్గదు.`;
        } else if (sim.mode === "periods_today") {
          const pList = sim.periodsSimulated.map((p) => `P${p}`).join(", ");
          core = isEn
            ? `If you skip ${pList} today, your attendance moves from ${sim.before.percentage}% to ${sim.after.percentage}% (${sim.after.attended}/${sim.after.total}). ${
                sim.after.safeSkip.isSafe
                  ? `You will still be safe and can skip ${sim.after.safeSkip.count} more periods.`
                  : `Warning: you will fall below 75% and need ${sim.after.safeSkip.count} classes.`
              }`
            : `ఈ రోజు ${pList} skip చేస్తే, మీ attendance ${sim.before.percentage}% నుండి ${sim.after.percentage}% అవుతుంది (${sim.after.attended}/${sim.after.total}). ${
                sim.after.safeSkip.isSafe
                  ? `మీరు ఇంకా safe zone లోనే ఉంటారు, ${sim.after.safeSkip.count} periods skip చేయొచ్చు.`
                  : `జాగ్రత్త: ఇది 75% కంటే తక్కువకు పడిపోతుంది, ${sim.after.safeSkip.count} periods attend అవ్వాలి.`
              }`;
        } else if (sim.mode === "upcoming_count") {
          const cnt = sim.periodsSimulated.length;
          core = isEn
            ? `If you miss the next ${cnt} periods, your attendance will be ${sim.after.percentage}% (down from ${sim.before.percentage}%). ${
                sim.after.safeSkip.isSafe
                  ? `You'll stay above 75% with ${sim.after.safeSkip.count} skips left.`
                  : `You will drop below 75% and need ${sim.after.safeSkip.count} classes.`
              }`
            : `వచ్చే ${cnt} periods miss అయితే మీ attendance ${sim.before.percentage}% నుండి ${sim.after.percentage}% కి వస్తుంది. ${
                sim.after.safeSkip.isSafe
                  ? `ఇంకా 75% పైన safe గానే ఉంటారు.`
                  : `75% కంటే తగ్గుతుంది, ${sim.after.safeSkip.count} classes attend అవ్వాలి.`
              }`;
        } else {
          core = isEn
            ? `If you don't attend tomorrow (${sim.periodsPerDay} periods), your attendance changes from ${sim.before.percentage}% to ${sim.after.percentage}% (${sim.after.attended}/${sim.after.total}). ${
                sim.after.safeSkip.isSafe
                  ? `You will stay safe above 75% with ${sim.after.safeSkip.count} periods of skip buffer.`
                  : `You will drop below 75% and need ${sim.after.safeSkip.count} classes to recover.`
              }`
            : `మీరు రేపు కాలేజీకి రాకపోతే (${sim.periodsPerDay} periods), మీ attendance ${sim.before.percentage}% నుండి ${sim.after.percentage}% అవుతుంది (${sim.after.attended}/${sim.after.total}). ${
                sim.after.safeSkip.isSafe
                  ? `మీరు ఇంకా safe zone లోనే ఉంటారు, మరో ${sim.after.safeSkip.count} periods skip చేయొచ్చు.`
                  : `మీరు 75% కంటే తక్కువకు పడిపోతారు, తిరిగి 75% రావడానికి ${sim.after.safeSkip.count} periods attend అవ్వాలి.`
              }`;
        }

        return {
          intent,
          replyText: core + alert,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
          cardData: { type: "simulation", simulation: sim },
        };
      }

      if (intent === "attendance_register") {
        const scope =
          ((parsed as { registerScope?: string }).registerScope as
            | "this_week"
            | "today"
            | "yesterday") || "this_week";
        const reg = await getDaywiseRegisterSummary(collegeId, targetRoll, { scope });
        const alert = formatLowSubjectsAlert(reg.lowSubjects, lang.style);

        const scopeLabelEn =
          scope === "today" ? "today" : scope === "yesterday" ? "yesterday" : "this week";
        const scopeLabelTe =
          scope === "today" ? "ఈ రోజు" : scope === "yesterday" ? "నిన్న" : "ఈ వారం";

        let core: string;
        if (reg.daysEvaluated === 0) {
          core = isEn
            ? `No periods are recorded on the portal for ${scopeLabelEn} yet.`
            : `${scopeLabelTe} portal లో ఇంకా ఏ periods mark కాలేదు.`;
        } else if (reg.totalAbsent === 0) {
          core = isEn
            ? `You haven't missed any periods ${scopeLabelEn}! You attended all ${reg.totalPresent} marked periods across ${reg.daysEvaluated} day${reg.daysEvaluated > 1 ? "s" : ""}.`
            : `${scopeLabelTe} మీరు ఒక్క period కూడా miss అవ్వలేదు! మొత్తం ${reg.totalPresent} periods కి హాజరయ్యారు.`;
        } else {
          const detailText = reg.missedDetails
            .slice(0, 3)
            .map((d) => `${d.day} (${d.absentPeriods.map((p) => `P${p}`).join(", ")})`)
            .join("; ");
          core = isEn
            ? `You missed ${reg.totalAbsent} period${reg.totalAbsent > 1 ? "s" : ""} ${scopeLabelEn} out of ${reg.totalPresent + reg.totalAbsent} marked: ${detailText}.`
            : `${scopeLabelTe} మీరు మొత్తం ${reg.totalAbsent} periods miss అయ్యారు (${reg.totalPresent} present): ${detailText}.`;
        }

        return {
          intent,
          replyText: core + alert,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
          cardData: { type: "register", register: reg },
        };
      }

      if (intent === "attendance_eod") {
        const eod = await projectEndOfDay(collegeId, targetRoll);
        const alert = formatLowSubjectsAlert(eod.lowSubjects, lang.style);
        const core = isEn
          ? `By end of today, your attendance is projected at ${eod.todayEndOfDay.percentage}% (${eod.todayEndOfDay.attended}/${eod.todayEndOfDay.total}), and by semester end at ${eod.semesterEndProjection.percentage}% if you attend all remaining classes.`
          : `ఈ రోజు end of day కి మీ attendance ${eod.todayEndOfDay.percentage}% (${eod.todayEndOfDay.attended}/${eod.todayEndOfDay.total}) ఉంటుంది, మరియు semester చివరి వరకు అన్ని classes కి వెళితే ${eod.semesterEndProjection.percentage}% అవుతుంది.`;

        return {
          intent,
          replyText: core + alert,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
          cardData: { type: "eod_projection", eod },
        };
      }
    }

    // ── COMBINED TIMETABLE + NAVIGATION ──────────────────────────────────────
    if (intent === "navigate_next_class") {
      const fromQuery = (parsed as { fromLocation?: string }).fromLocation || "main-gate";
      const result = await navigateToNextClass(collegeId, profile, fromQuery, atClock);
      const nc = result.nextClass;
      const route = result.route;

      if (!nc.slot) {
        const msg = isEn
          ? "No upcoming classes were found in your timetable."
          : "మీ timetable లో తర్వాత class ఏమీ కనపడలేదు.";
        return {
          intent,
          replyText: msg,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
        };
      }

      const whenLabelEn = nc.isToday
        ? `today at ${nc.timing?.startTime || `Period ${nc.slot.period}`}`
        : `classes are over today; next is ${nc.day} Period ${nc.slot.period} at ${nc.timing?.startTime || ""}`;
      const whenLabelTe = nc.isToday
        ? `ఈ రోజు ${nc.timing?.startTime || `Period ${nc.slot.period}`} కి`
        : `ఈ రోజు క్లాసులు ముగిశాయి; తర్వాత క్లాస్ ${nc.day} రోజు ${nc.timing?.startTime || ""} కి`;

      let dirEn = "";
      let dirTe = "";
      if (route && route.found) {
        if (route.sameLocation) {
          dirEn = `You are already at ${route.toNode?.name}. Head to room ${nc.slot.room}.`;
          dirTe = `మీరు ఇప్పటికే ${route.toNode?.teName || route.toNode?.name} దగ్గరే ఉన్నారు. నేరుగా room ${nc.slot.room} కి వెళ్ళండి.`;
        } else {
          dirEn =
            `From ${route.fromNode?.name}: ` +
            formatDirectionsSentences(route.steps, true);
          dirTe =
            `${route.fromNode?.teName || route.fromNode?.name} నుండి: ` +
            formatDirectionsSentences(route.steps, false);
        }
      }

      const replyText = isEn
        ? `Your next class is ${nc.slot.subjectFullName} (${nc.slot.subject}) with ${nc.slot.faculty} (${whenLabelEn}) in Room ${nc.slot.room}, ${nc.slot.building}. ${dirEn}`
        : `మీ next class ${nc.slot.subjectFullName} (${nc.slot.subject}), ${nc.slot.faculty} గారితో ${whenLabelTe} Room ${nc.slot.room}, ${nc.slot.building} లో ఉంది. ${dirTe}`;

      return {
        intent,
        replyText,
        ttsLanguage: lang.ttsLanguage,
        languageStyle: lang.style,
        languageLabel: lang.label,
        usedLlmParser,
        logicMs: Date.now() - started,
        cardData: { type: "navigate_next_class", nextClass: nc, route },
      };
    }

    // ── NEXT CLASS / STAFF FREE PERIOD / SCHEDULE ────────────────────────────
    if (intent === "next_class") {
      const nc = await getNextClass(collegeId, profile, atClock);
      if (!nc.slot) {
        const msg = isEn
          ? "No upcoming class found in the timetable."
          : "Timetable లో తర్వాత క్లాస్ ఏమీ లేదు.";
        return {
          intent,
          replyText: msg,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
        };
      }

      const replyText = isEn
        ? `${nc.isToday ? "Your next class today" : `Classes are done for today; your next class (${nc.day})`} is ${nc.slot.subjectFullName} (${nc.slot.subject}) for section ${nc.slot.sectionId} at ${nc.timing?.startTime || `Period ${nc.slot.period}`} in Room ${nc.slot.room}, ${nc.slot.building}.`
        : `${nc.isToday ? "మీ next class" : `ఈ రోజు క్లాసులు అయిపోయాయి; తర్వాత క్లాస్ ${nc.day} రోజు`} ${nc.slot.subjectFullName} (${nc.slot.subject}), section ${nc.slot.sectionId}, సమయం ${nc.timing?.startTime || `Period ${nc.slot.period}`}, Room ${nc.slot.room}, ${nc.slot.building} లో ఉంది.`;

      return {
        intent,
        replyText,
        ttsLanguage: lang.ttsLanguage,
        languageStyle: lang.style,
        languageLabel: lang.label,
        usedLlmParser,
        logicMs: Date.now() - started,
        cardData: { type: "next_class", nextClass: nc },
      };
    }

    if (intent === "next_free_period") {
      if (profile.role !== "staff") {
        const sched = await getTimetableForStudentReply(collegeId, profile, isEn);
        return {
          intent,
          replyText: sched.text,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
          cardData: sched.cardData,
        };
      }
      const fp = await getNextFreePeriod(collegeId, profile.id, atClock);
      const replyText = !fp.period
        ? isEn
          ? "No free period found in your mock timetable."
          : "మీ timetable లో ఖాళీ పీరియడ్ కనపడలేదు."
        : isEn
          ? `${fp.isToday ? "Your next free period today" : `College hours are over today; your next free period on ${fp.day}`} is Period ${fp.period} (${fp.timing?.startTime} to ${fp.timing?.endTime}).`
          : `${fp.isToday ? "ఈ రోజు మీ next free period" : `ఈ రోజు క్లాసులు ముగిశాయి; ${fp.day} రోజు మీ next free period`} Period ${fp.period} (${fp.timing?.startTime} నుండి ${fp.timing?.endTime} వరకు) ఖాళీగా ఉంది.`;

      return {
        intent,
        replyText,
        ttsLanguage: lang.ttsLanguage,
        languageStyle: lang.style,
        languageLabel: lang.label,
        usedLlmParser,
        logicMs: Date.now() - started,
        cardData: { type: "next_free_period", nextFree: fp },
      };
    }

    if (intent === "staff_schedule" || intent === "student_timetable") {
      if (profile.role === "staff") {
        const sched = await getStaffTimetable(collegeId, profile.id, undefined, atClock);
        const classesList = sched.teachingSlots
          .map((s) => `P${s.period} ${s.subject} (${s.sectionId}, ${s.room})`)
          .join(", ");
        const freeList = sched.freePeriods.map((f) => `P${f.period}`).join(", ");
        const replyText = isEn
          ? `For ${sched.day}, you have ${sched.teachingSlots.length} teaching classes: ${classesList || "none"}. Your free periods are ${freeList}.`
          : `${sched.day} రోజు మీకు ${sched.teachingSlots.length} క్లాసులు ఉన్నాయి: ${classesList || "లేవు"}. ఖాళీ పీరియడ్లు: ${freeList}.`;
        return {
          intent,
          replyText,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
          cardData: { type: "staff_schedule", schedule: sched },
        };
      } else {
        const sched = await getTimetableForStudentReply(collegeId, profile, isEn, atClock);
        return {
          intent,
          replyText: sched.text,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
          cardData: sched.cardData,
        };
      }
    }

    // ── CAMPUS NAVIGATION ────────────────────────────────────────────────────
    if (intent === "navigate") {
      const fromQ = (parsed as { fromLocation?: string }).fromLocation || "main-gate";
      const toQ = (parsed as { toLocation?: string }).toLocation || "";
      if (!toQ) {
        const msg = isEn
          ? "Which place or room would you like me to guide you to? For example, say A-23, D-32, Library, Mark Zuckerberg lab, or Main Canteen."
          : "మీరు ఏ room లేదా place కి వెళ్ళాలో చెప్పండి. ఉదాహరణకు A-23, D-32, Library, Mark Zuckerberg lab, లేదా Main Canteen అని అడగండి.";
        return {
          intent,
          replyText: msg,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
        };
      }
      const route = findShortestPath(collegeId, fromQ, toQ);

      if (!route.found) {
        const validPlaces = config.campusGraph.nodes.map((n) => n.name).slice(0, 6).join(", ");
        const msg = isEn
          ? `${route.error || "I could not find that campus location."} Try places like ${validPlaces}.`
          : `ఆ campus location కనపడలేదు. ${validPlaces} లాంటి పేర్లు చెప్పండి.`;
        return {
          intent,
          replyText: msg,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
        };
      }

      let replyText: string;
      if (route.sameLocation) {
        replyText = isEn
          ? `You are already at ${route.toNode?.name}.`
          : `మీరు ఇప్పటికే ${route.toNode?.teName || route.toNode?.name} దగ్గరే ఉన్నారు.`;
      } else {
        const stepsEn = formatDirectionsSentences(route.steps, true);
        const stepsTe = formatDirectionsSentences(route.steps, false);
        replyText = isEn
          ? `To reach ${route.toNode?.name} from ${route.fromNode?.name}: ${stepsEn}`
          : `${route.fromNode?.teName || route.fromNode?.name} నుండి ${route.toNode?.teName || route.toNode?.name} కి దారి: ${stepsTe}`;
      }

      return {
        intent,
        replyText,
        ttsLanguage: lang.ttsLanguage,
        languageStyle: lang.style,
        languageLabel: lang.label,
        usedLlmParser,
        logicMs: Date.now() - started,
        cardData: { type: "navigation", route },
      };
    }

    // ── CANTEEN PRICE COMPARISON ─────────────────────────────────────────────
    if (intent === "canteen_price") {
      const q = (parsed as { canteenItem?: string }).canteenItem || "";
      if (!q) {
        const items = listMenuItems(collegeId).slice(0, 6);
        const sample = items.map((i) => `${i.itemName} ₹${i.price}`).join(", ");
        const msg = isEn
          ? `Here are some canteen items: ${sample}. Ask me for a specific item like biryani or dosa!`
          : `క్యాంటీన్ లో కొన్ని items: ${sample}. మీరు biryani లేదా dosa లాంటి item పేరు అడగండి!`;
        return {
          intent,
          replyText: msg,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
          cardData: { type: "canteen_menu", items },
        };
      }

      const cmp = queryItemPrice(collegeId, q);
      if (!cmp.found) {
        const msg = isEn
          ? `Sorry, "${q}" wasn't found in either canteen's active menu.`
          : `క్షమించండి, "${q}" రెండు క్యాంటీన్ల menu లోనూ లేదు.`;
        return {
          intent,
          replyText: msg,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
        };
      }

      const lines = cmp.matches.map((m) => `${m.canteenName}: ${m.itemName} ₹${m.price}`).join("; ");
      let replyText: string;
      if (cmp.matches.length === 1) {
        const only = cmp.matches[0];
        replyText = isEn
          ? `${only.itemName} is available at ${only.canteenName} for ${only.price} rupees.`
          : `${only.itemName} కేవలం ${only.canteenName} లో మాత్రమే ఉంది, ధర ${only.price} రూపాయలు.`;
      } else if (cmp.allSamePrice) {
        replyText = isEn
          ? `Both canteens have it at the same price (${cmp.cheapestItem!.price} rupees): ${lines}.`
          : `రెండు క్యాంటీన్లలోనూ ఒకే ధర (${cmp.cheapestItem!.price} రూపాయలు): ${lines}.`;
      } else {
        replyText = isEn
          ? `${lines}. ${cmp.cheapestItem!.canteenName} is cheaper by ${cmp.priceDifference} rupees (${cmp.cheapestItem!.price} rupees).`
          : `${lines}. ${cmp.cheapestItem!.canteenName} లో ${cmp.priceDifference} రూపాయలు తక్కువగా ఉంది (${cmp.cheapestItem!.price} రూపాయలు).`;
      }

      return {
        intent,
        replyText,
        ttsLanguage: lang.ttsLanguage,
        languageStyle: lang.style,
        languageLabel: lang.label,
        usedLlmParser,
        logicMs: Date.now() - started,
        cardData: { type: "canteen_price", comparison: cmp },
      };
    }

    // ── CAMPUS CLUBS & CLUB LEADER VOICE UPDATES ──────────────────────────────
    if (intent === "club_update") {
      if (profile.role !== "club_leader" || !profile.clubId) {
        const msg = isEn
          ? "Only signed-in Club Leaders can update a club announcement."
          : "కేవలం Club Leaders మాత్రమే club announcement మార్చగలరు.";
        return {
          intent,
          replyText: msg,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
        };
      }

      const rawPitch =
        (parsed as { clubPitchText?: string }).clubPitchText?.trim() || transcript.trim();
      const hasTeluguScript = /[\u0C00-\u0C7F]/.test(rawPitch);
      const enVersion =
        isEn || !hasTeluguScript
          ? rawPitch
          : (await translateClubPitchToEnglish(rawPitch)) || undefined;
      const updatedClub = updateClubProfile(collegeId, profile.clubId, {
        ...(isEn
          ? { pitchEn: rawPitch, pitchTe: rawPitch }
          : { pitchTe: rawPitch, ...(enVersion ? { pitchEn: enVersion } : {}) }),
        fromVoice: true,
      });

      const replyText = isEn
        ? `Updated ${updatedClub.name}! Students asking about clubs will now hear: "${updatedClub.pitchEn}"`
        : `${updatedClub.name} వివరాలు update అయ్యాయి! ఇకపై students అడిగితే ఇది వింటారు: "${updatedClub.pitchTe}"`;

      return {
        intent,
        replyText,
        ttsLanguage: lang.ttsLanguage,
        languageStyle: lang.style,
        languageLabel: lang.label,
        usedLlmParser,
        logicMs: Date.now() - started,
        cardData: { type: "club_update", club: updatedClub },
      };
    }

    if (intent === "club_info") {
      const targetClubId =
        (parsed as { clubQuery?: string }).clubQuery === "my_club"
          ? profile.clubId || ""
          : (parsed as { clubId?: string }).clubId || "";
      const club = targetClubId
        ? getClubById(collegeId, targetClubId)
        : findClubByQuery(collegeId, transcript);

      if (!club) {
        const clubs = listClubs(collegeId);
        const names = clubs.map((c) => c.name).join(", ");
        const msg = isEn
          ? `I couldn't match a specific club. Active clubs are: ${names}.`
          : `ఆ పేరుతో club కనపడలేదు. మన active clubs: ${names}.`;
        return {
          intent: "club_list",
          replyText: msg,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
          cardData: { type: "club_list", clubs },
        };
      }

      const pitch = isEn ? club.pitchEn : club.pitchTe;
      const includeRoute = Boolean((parsed as { includeRoute?: boolean }).includeRoute);
      const fromQ = (parsed as { fromLocation?: string }).fromLocation || "main-gate";
      const route =
        includeRoute && club.nodeId
          ? findShortestPath(collegeId, fromQ, club.nodeId)
          : null;

      let dirExtra = "";
      if (route && route.found && !route.sameLocation) {
        dirExtra = " " + formatDirectionsSentences(route.steps, isEn);
      }

      const joinTagEn = club.joinOpen ? "Open for students to join." : "Registrations currently closed.";
      const joinTagTe = club.joinOpen ? "కొత్త students join అవ్వొచ్చు." : "ప్రస్తుతం registrations closed ఉన్నాయి.";

      const replyText = isEn
        ? `${club.name}, led by ${club.leaderName}, meets on ${club.meetingDay} at ${club.meetingTime} in Room ${club.room}. ${pitch} ${joinTagEn}${dirExtra}`
        : `${club.name} (Lead: ${club.leaderName}), ప్రతి ${club.meetingDay} ${club.meetingTime} కి Room ${club.room} లో కలుస్తుంది. ${pitch} ${joinTagTe}${dirExtra}`;

      return {
        intent,
        replyText,
        ttsLanguage: lang.ttsLanguage,
        languageStyle: lang.style,
        languageLabel: lang.label,
        usedLlmParser,
        logicMs: Date.now() - started,
        cardData: { type: "club_info", club, route },
      };
    }

    if (intent === "club_list") {
      const clubs = listClubs(collegeId);
      if (clubs.length === 0) {
        const msg = isEn
          ? "No campus clubs are configured yet for this college."
          : "ఈ కాలేజీకి ఇంకా clubs వివరాలు add చేయలేదు.";
        return {
          intent,
          replyText: msg,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
        };
      }

      const listSummaryEn = clubs
        .map(
          (c, i) =>
            `${i + 1}) ${c.name} (led by ${c.leaderName}, ${c.meetingDay} ${c.meetingTime}, Room ${c.room}) — ${c.pitchEn}`
        )
        .join(" ");
      const listSummaryTe = clubs
        .map(
          (c, i) =>
            `${i + 1}) ${c.name} (Lead: ${c.leaderName}, ${c.meetingDay} ${c.meetingTime}, Room ${c.room}) — ${c.pitchTe}`
        )
        .join(" ");

      const replyText = isEn
        ? `Here are the ${clubs.length} campus clubs: ${listSummaryEn}`
        : `మన క్యాంపస్‌లో ${clubs.length} clubs ఉన్నాయి: ${listSummaryTe}`;

      return {
        intent,
        replyText,
        ttsLanguage: lang.ttsLanguage,
        languageStyle: lang.style,
        languageLabel: lang.label,
        usedLlmParser,
        logicMs: Date.now() - started,
        cardData: { type: "club_list", clubs },
      };
    }

    // ── IAN INSTITUTIONAL HIERARCHY WORKFLOW ─────────────────────────────────
    if (intent === "hierarchy_submit") {
      if (profile.role !== "student" && profile.role !== "club_leader") {
        const msg = isOfficialHierarchyRole(profile.role)
          ? isEn
            ? "Officials review and decide requests. Say 'show pending approvals' or 'approve latest request'."
            : "అధికారులు requests ను review చేస్తారు. 'pending approvals ఏమున్నాయి' లేదా 'approve latest request' అని అడగండి."
          : isEn
            ? "Academic permission and leave requests can only be submitted by Students or Club Leaders."
            : "అకడమిక్ పర్మిషన్ లేదా లీవ్ రిక్వెస్టులు కేవలం Students మరియు Club Leaders మాత్రమే పంపగలరు.";
        return {
          intent: "hierarchy_status",
          replyText: msg,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
        };
      }

      const created = createHierarchyRequest(collegeId, profile, {
        description: transcript,
      });
      const chainText = created.workflow.slice(1).join(" -> ");
      const replyText = isEn
        ? `Submitted request ${created.id} (${created.title}) under ${created.category}. Routed through ${chainText}, starting with ${created.assignedCoordinatorName || "Class Coordinator"}. Open IAN Mode to view the AI formal letter and live timeline.`
        : `మీ request ${created.id} (${created.title}) submit అయింది! ఇది ${chainText} ద్వారా ${created.assignedCoordinatorName || "Class Coordinator"} వద్దకు వెళ్ళింది. Formal letter మరియు timeline కోసం IAN Mode లో చూడండి.`;

      return {
        intent,
        replyText,
        ttsLanguage: lang.ttsLanguage,
        languageStyle: lang.style,
        languageLabel: lang.label,
        usedLlmParser,
        logicMs: Date.now() - started,
        cardData: { type: "hierarchy_submit", request: created },
      };
    }

    if (intent === "hierarchy_status") {
      const summary = listHierarchyRequests(collegeId, profile);
      const isOff = isOfficialHierarchyRole(profile.role);

      if (isOff) {
        if (summary.pendingForMe.length === 0) {
          const msg = isEn
            ? `No pending requests are waiting on your desk right now (${summary.stats.approved} approved across department).`
            : `ప్రస్తుతం మీ desk వద్ద pending approvals ఏమీ లేవు (${summary.stats.approved} requests approve అయ్యాయి).`;
          return {
            intent,
            replyText: msg,
            ttsLanguage: lang.ttsLanguage,
            languageStyle: lang.style,
            languageLabel: lang.label,
            usedLlmParser,
            logicMs: Date.now() - started,
            cardData: { type: "hierarchy_status", summary },
          };
        }

        const listStr = summary.pendingForMe
          .slice(0, 3)
          .map((r, i) => `${i + 1}) ${r.id}: ${r.title} by ${r.studentName} (${r.status})`)
          .join("; ");
        const replyText = isEn
          ? `You have ${summary.pendingForMe.length} pending request${summary.pendingForMe.length > 1 ? "s" : ""} at your stage: ${listStr}. Say 'approve' or 'forward' followed by the ID.`
          : `మీ desk వద్ద ${summary.pendingForMe.length} pending approvals ఉన్నాయి: ${listStr}. Approve లేదా forward చేయమని చెప్పండి.`;

        return {
          intent,
          replyText,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
          cardData: { type: "hierarchy_status", summary },
        };
      }

      if (summary.visible.length === 0) {
        const msg = isEn
          ? "You haven't submitted any hierarchy approval requests yet. Switch to IAN Hierarchy Mode or say 'request on-duty leave for hackathon'."
          : "మీరు ఇంకా ఏ approval request submit చేయలేదు. IAN Mode లో కొత్త request పంపండి.";
        return {
          intent,
          replyText: msg,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
          cardData: { type: "hierarchy_status", summary },
        };
      }

      const itemsStr = summary.visible
        .slice(0, 3)
        .map((r) => `${r.id} (${r.title}): ${r.status}`)
        .join("; ");
      const replyText = isEn
        ? `You have ${summary.visible.length} request${summary.visible.length > 1 ? "s" : ""}: ${itemsStr}.`
        : `మీకు ${summary.visible.length} requests ఉన్నాయి: ${itemsStr}.`;

      return {
        intent,
        replyText,
        ttsLanguage: lang.ttsLanguage,
        languageStyle: lang.style,
        languageLabel: lang.label,
        usedLlmParser,
        logicMs: Date.now() - started,
        cardData: { type: "hierarchy_status", summary },
      };
    }

    if (intent === "hierarchy_decide") {
      if (!isOfficialHierarchyRole(profile.role)) {
        const msg = isEn
          ? "Only Class Coordinators, Deputy HODs, HODs, or Admins can approve or forward requests."
          : "కేవలం Coordinators, Deputy HOD, HOD మాత్రమే requests ను approve లేదా forward చేయగలరు.";
        return {
          intent,
          replyText: msg,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
        };
      }

      const summary = listHierarchyRequests(collegeId, profile);
      const explicitId = (parsed as { requestId?: string }).requestId;
      const targetReq = explicitId
        ? summary.pendingForMe.find((r) => r.id.toUpperCase() === explicitId.toUpperCase()) ||
          findRequestByQuery(summary.visible, explicitId)
        : findRequestByQuery(summary.pendingForMe, transcript);

      if (!targetReq) {
        const msg = isEn
          ? "No matching pending request found on your desk."
          : "మీ desk వద్ద ఆ request కనపడలేదు.";
        return {
          intent,
          replyText: msg,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser,
          logicMs: Date.now() - started,
        };
      }

      const decision = ((parsed as { decision?: string }).decision || "approve") as
        | "approve"
        | "forward"
        | "changes"
        | "reject";
      const remark =
        (parsed as { remark?: string }).remark ||
        ((decision === "changes" || decision === "reject")
          ? "Recorded via VOX Voice Command."
          : undefined);

      const updated = decideHierarchyRequest(collegeId, profile, targetReq.id, decision, remark);
      const replyText = isEn
        ? `${updated.id} (${updated.title}) updated: status is now ${updated.status}.`
        : `${updated.id} (${updated.title}) అప్డేట్ అయింది — కొత్త status: ${updated.status}.`;

      return {
        intent,
        replyText,
        ttsLanguage: lang.ttsLanguage,
        languageStyle: lang.style,
        languageLabel: lang.label,
        usedLlmParser,
        logicMs: Date.now() - started,
        cardData: { type: "hierarchy_decide", request: updated },
      };
    }

    // ── GENERAL CONVERSATIONAL FALLBACK (direct reply only to what was asked) ─
    const explicitlyAskedHelp = /^(help|menu|what can you do|సహాయం|ఏం చేయగలవు)/i.test(
      transcript.trim()
    );
    if (!explicitlyAskedHelp) {
      const timingsSummary = config.periodTimings
        .slice(0, 8)
        .map((p) => `P${p.period}: ${p.startTime}-${p.endTime}`)
        .join(", ");
      const campusSummary = `Locations: ${config.campusGraph.nodes.map((n) => n.name).join(", ")}. Timings: ${timingsSummary}.`;
      const profileSummary = `${profile.name} (${profile.role}, ID ${profile.id}, section ${profile.section || "N/A"}, subjects ${(profile.subjects || []).slice(0, 8).join(", ")})`;

      const llmReply = await answerGeneralQueryWithSarvamLLM({
        transcript,
        languageStyle: lang.style,
        collegeName: config.name,
        profileSummary,
        campusContext: campusSummary,
      });

      if (llmReply) {
        return {
          intent: "general_reply",
          replyText: llmReply,
          ttsLanguage: lang.ttsLanguage,
          languageStyle: lang.style,
          languageLabel: lang.label,
          usedLlmParser: true,
          logicMs: Date.now() - started,
        };
      }
    }

    const helpMsg = explicitlyAskedHelp
      ? isEn
        ? `I can check attendance, simulate skips, show weekly missed periods, check your next class, give campus directions, and compare canteen prices.`
        : `నేను మీ attendance, skip simulation, weekly missed periods, next class, campus directions, మరియు canteen prices చెప్పగలను.`
      : isEn
        ? `I didn't catch a specific request. Please ask your question again.`
        : `మీ ప్రశ్న స్పష్టంగా అర్థం కాలేదు, దయచేసి మళ్ళీ అడగండి.`;

    return {
      intent: explicitlyAskedHelp ? "help" : "unknown",
      replyText: helpMsg,
      ttsLanguage: lang.ttsLanguage,
      languageStyle: lang.style,
      languageLabel: lang.label,
      usedLlmParser,
      logicMs: Date.now() - started,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Something went wrong.";
    return {
      intent: "error",
      replyText: isEn
        ? `Sorry, I ran into an issue: ${errMsg}`
        : `క్షమించండి, చిన్న సమస్య వచ్చింది: ${errMsg}`,
      ttsLanguage: lang.ttsLanguage,
      languageStyle: lang.style,
      languageLabel: lang.label,
      usedLlmParser,
      logicMs: Date.now() - started,
    };
  }
}

async function getTimetableForStudentReply(
  collegeId: string,
  profile: UserProfile,
  isEn: boolean,
  atClock?: string
) {
  const nc = await getNextClass(collegeId, profile, atClock);
  const { getTimetable } = await import("@/services/timetable/mockTimetable");
  const tt = await getTimetable(collegeId, profile.section);
  const day = nc.day;
  const daySlots = tt.slots.filter((s) => s.day === day).sort((a, b) => a.period - b.period);
  const list = daySlots.map((s) => `P${s.period} ${s.subject} (${s.room})`).join(", ");
  const text = isEn
    ? `Here is ${day}'s schedule for ${tt.sectionId}: ${list}.`
    : `${day} రోజు ${tt.sectionId} టైమ్ టేబుల్: ${list}.`;
  return { text, cardData: { type: "timetable", day, sectionId: tt.sectionId, slots: daySlots } };
}

export { resolveLocation };
