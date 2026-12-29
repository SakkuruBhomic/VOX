// End-to-end verification script against a running local VOX server (http://localhost:3000)
// Run: node scripts/verify-services.mjs

import assert from "node:assert/strict";

const BASE = process.env.API_BASE || "http://localhost:3000";

function cookieFromSetCookie(headers) {
  const raw = headers.getSetCookie ? headers.getSetCookie() : [];
  return raw.map((c) => c.split(";")[0]).join("; ");
}

async function req(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, opts);
  const contentType = res.headers.get("content-type") || "";
  const body = contentType.includes("application/json")
    ? await res.json()
    : Buffer.from(await res.arrayBuffer());
  return { status: res.status, ok: res.ok, headers: res.headers, body };
}

console.log(`\n🚀 Verifying VOX at ${BASE}...\n`);

// 1. Health & Multi-College Configs
const health = await req("/api/health");
assert.equal(health.status, 200);
assert.equal(health.body.sarvamConfigured, true, "Sarvam key must be configured");
assert.equal(health.body.portalConfigured, true, "Portal credentials must be configured");
console.log("1. Health check OK:", health.body.collegeId, "sarvam=true, portal=true");

const colleges = await req("/api/colleges");
assert.equal(colleges.status, 200);
assert.ok(colleges.body.colleges.length >= 2, "Expected >=2 college configs");
console.log("2. Multi-college configs OK:", colleges.body.colleges.map((c) => c.id).join(", "));

// 2. Student Login (Roll Number Only — VIIT Portal)
const stuLogin = await req("/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ loginType: "student", collegeId: "viit", rollNo: "26L31A05DJ" }),
});
assert.equal(stuLogin.status, 200, `Student login failed: ${JSON.stringify(stuLogin.body)}`);
assert.equal(stuLogin.body.profile.role, "student");
assert.ok(stuLogin.body.attendance.overall.percentage > 0);
const stuCookie = cookieFromSetCookie(stuLogin.headers);
console.log(
  `3. Student login OK: ${stuLogin.body.profile.name} (${stuLogin.body.attendance.overall.percentage}%, safeSkip=${stuLogin.body.attendance.safeSkip.count})`
);

// 3. Student Voice Queries (Telugu, Tenglish, English)
const queries = [
  { label: "Overall (Te)", q: "నా attendance ఎంత?" },
  { label: "Subject Att (En)", q: "What is my DLD attendance?" },
  { label: "Explicit Skip Count (En)", q: "How many classes can I skip?" },
  { label: "Tomorrow Absent (Te)", q: "attendance ఎంత ఉంటుంది నేను రేపు రాకపోతే", atClock: "Tue 10:15" },
  { label: "P6 & P7 Skip (Tenglish)", q: "6th and 7th period skip చేస్తే?" },
  { label: "Weekly Register (Te)", q: "ఈ వారం ఎన్ని periods miss అయ్యాను" },
  { label: "Combined Nav + Next Class", q: "ఇక్కడ ఉన్నాను Library దగ్గర, next class ఎక్కడ", atClock: "Tue 10:15" },
  { label: "Point-to-Point Nav", q: "nenu ఇక్కడ ఉన్నాను Main Gate, D-32 ఎక్కడ undi" },
  { label: "Floor 2 to Floor 4 Nav", q: "nenu A-23 lo unnanu, AB-04 ఎక్కడ ఉంది" },
  { label: "Named Lab Floor 3", q: "Mark Zuckerberg lab ఎక్కడ ఉంది" },
  { label: "Guide Reverse Order Nav", q: "guide me to D-32 from A-23" },
  { label: "Guide Wing to Cross Floor Nav", q: "guide us from B-22 to F-44" },
  { label: "Missing Dest Nav Prompt", q: "guide us to the destination" },
  { label: "Canteen Price (Te)", q: "biryani ఎంత" },
  { label: "English Query", q: "What will my attendance be if I skip tomorrow?" },
];

for (const item of queries) {
  const r = await req("/api/voice/query", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: stuCookie },
    body: JSON.stringify({ transcript: item.q, atClock: item.atClock }),
  });
  assert.equal(r.status, 200, `Query failed for ${item.label}: ${JSON.stringify(r.body)}`);
  assert.ok(r.body.replyText.length > 10);
  if (item.label === "Overall (Te)" || item.label === "Subject Att (En)") {
    assert.doesNotMatch(r.body.replyText, /skip/i, "Attendance query must not volunteer skip count");
  }
  if (item.label === "Explicit Skip Count (En)") {
    assert.match(r.body.replyText, /safely skip/i, "Explicit skip query should still report skip count");
  }
  if (item.label.includes("Nav")) {
    assert.doesNotMatch(r.body.replyText, /\b(meters?|mins?|minutes?|మీటర్లు|నిమిషాలు|నిమిషాల)\b/i);
    assert.doesNotMatch(r.body.replyText, /\bsteps?\b|Stairs or Stairs|Step off the West Stairs|GENTS TOILET|A-21 CSE/i);
  }
  if (item.label === "Guide Reverse Order Nav") {
    assert.equal(r.body.cardData?.route?.fromNode?.id, "f2-a23");
    assert.equal(r.body.cardData?.route?.toNode?.id, "f3-d32");
    assert.ok((r.body.cardData?.route?.steps?.length ?? 99) <= 4, `Expected <=4 clear steps, got ${r.body.cardData?.route?.steps?.length}`);
  }
  if (item.label === "Floor 2 to Floor 4 Nav") {
    assert.ok((r.body.cardData?.route?.steps?.length ?? 99) <= 2, `Expected <=2 steps for A-23 -> AB-04, got ${r.body.cardData?.route?.steps?.length}`);
  }
  if (item.label === "Guide Wing to Cross Floor Nav") {
    assert.ok((r.body.cardData?.route?.steps?.length ?? 99) <= 4, `Expected <=4 steps for B-22 -> F-44, got ${r.body.cardData?.route?.steps?.length}`);
  }
  console.log(`4. [${item.label}] intent=${r.body.intent} lang=${r.body.ttsLanguage} (${r.body.logicMs}ms) -> ${r.body.replyText.slice(0, 120)}...`);
}

// 4. Proactive <75% Alert Verification via NSRIT Demo College (which has <75% subjects DBMS & DAA)
const demoLogin = await req("/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ loginType: "student", collegeId: "nsrit-demo", rollNo: "24NU1A0501" }),
});
assert.equal(demoLogin.status, 200);
const demoCookie = cookieFromSetCookie(demoLogin.headers);
const demoAttQ = await req("/api/voice/query", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: demoCookie },
  body: JSON.stringify({ transcript: "What is my attendance?" }),
});
assert.equal(demoAttQ.status, 200);
assert.match(demoAttQ.body.replyText, /below 75%/i, "Expected proactive <75% alert");
assert.doesNotMatch(demoAttQ.body.replyText, /safely skip/i, "English overall attendance must not mention skip count");
console.log("5. Proactive <75% alert verified:", demoAttQ.body.replyText);

// 5. Full Speech Round-Trip: Text -> Bulbul TTS -> Saaras STT -> Query -> Bulbul TTS
const tts1 = await req("/api/voice/tts", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ text: "biryani ఎంత", languageCode: "te-IN" }),
});
assert.equal(tts1.status, 200);
assert.ok(tts1.body.length > 1000, "Expected non-empty MP3 buffer from Bulbul TTS");
const ttsMs1 = tts1.headers.get("x-tts-latency-ms");

const sttForm = new FormData();
sttForm.append("file", new Blob([tts1.body], { type: "audio/mp3" }), "q.mp3");
const sttRes = await fetch(`${BASE}/api/voice/stt`, {
  method: "POST",
  headers: { Cookie: stuCookie },
  body: sttForm,
});
const sttJson = await sttRes.json();
assert.equal(sttRes.status, 200, `STT failed: ${JSON.stringify(sttJson)}`);
assert.ok(sttJson.transcript.length > 0);
console.log(
  `6. Speech Round-Trip STT OK (${sttJson.sttMs}ms, model=${sttJson.modelUsed}, lang=${sttJson.languageCode}): "${sttJson.transcript}" (TTS gen was ${ttsMs1}ms)`
);

// 6. Staff Login + Next Free Period & Next Class
const staffLogin = await req("/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ loginType: "staff", collegeId: "viit", staffId: "FAC101", password: "staff123" }),
});
assert.equal(staffLogin.status, 200);
const staffCookie = cookieFromSetCookie(staffLogin.headers);

const freeQ = await req("/api/voice/query", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: staffCookie },
  body: JSON.stringify({ transcript: "next free period ఎప్పుడు", atClock: "Tue 10:15" }),
});
assert.equal(freeQ.status, 200);
assert.equal(freeQ.body.intent, "next_free_period");
console.log("7. Staff free period OK:", freeQ.body.replyText);

const nextClsQ = await req("/api/voice/query", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: staffCookie },
  body: JSON.stringify({ transcript: "which class do I have next", atClock: "Tue 10:15" }),
});
assert.equal(nextClsQ.status, 200);
assert.equal(nextClsQ.body.intent, "next_class");
console.log("8. Staff next class OK:", nextClsQ.body.replyText);

// 7. Canteen Login + Menu Update + Price Comparison Reflection
const c1Login = await req("/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ loginType: "staff", collegeId: "viit", staffId: "CANTEEN1", password: "canteen1" }),
});
assert.equal(c1Login.status, 200);
assert.equal(c1Login.body.profile.role, "canteen");
const c1Cookie = cookieFromSetCookie(c1Login.headers);

const addSpecial = await req("/api/canteen", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: c1Cookie },
  body: JSON.stringify({ itemName: "Special Dum Biryani", price: 115, category: "Meals" }),
});
assert.equal(addSpecial.status, 200);

const priceCheck = await req("/api/voice/query", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: stuCookie },
  body: JSON.stringify({ transcript: "biryani ఎంత" }),
});
assert.equal(priceCheck.status, 200);
assert.match(priceCheck.body.replyText, /115/);
console.log("9. Canteen update + price comparison OK:", priceCheck.body.replyText);

// Clean up test special item
const addedId = addSpecial.body.item.id;
await req(`/api/canteen?id=${encodeURIComponent(addedId)}`, {
  method: "DELETE",
  headers: { Cookie: c1Cookie },
});

// 7b. Attendance Simulator & Staff Timetable API Verification
const simSkipRes = await req("/api/attendance/simulate", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: stuCookie },
  body: JSON.stringify({ periods: [6, 7] }),
});
assert.equal(simSkipRes.status, 200, "Attendance skip simulator must succeed");

const simEodRes = await req("/api/attendance/simulate", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: stuCookie },
  body: JSON.stringify({ mode: "eod" }),
});
assert.equal(simEodRes.status, 200, "Attendance EOD simulator must succeed");

const staffTtRes = await req(
  "/api/timetable?collegeId=viit&role=staff&staffId=FAC101&atClock=Tue%2010:15",
  { headers: { Cookie: staffCookie } }
);
assert.equal(staffTtRes.status, 200);
assert.equal(staffTtRes.body.role, "staff");
assert.ok(Array.isArray(staffTtRes.body.schedule?.allTeachingSlots), "Staff full-week teaching slots expected");
assert.ok(staffTtRes.body.schedule?.day === "Tue");
console.log("9b. Attendance simulators & Staff full-week Timetable API OK");

// 8. Student Club Listing + Info + Club Leader Voice Update Reflection
const clubsListQ = await req("/api/voice/query", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: stuCookie },
  body: JSON.stringify({ transcript: "Campus లో ఏం clubs ఉన్నాయి?" }),
});
assert.equal(clubsListQ.status, 200);
assert.equal(clubsListQ.body.intent, "club_list");
assert.match(clubsListQ.body.replyText, /VIIT Coding & AI Club/);
assert.match(clubsListQ.body.replyText, /Vignan Robotics & IoT Club/);
console.log("10. Student club list OK:", clubsListQ.body.replyText.slice(0, 120) + "...");

const clubSpecificQ = await req("/api/voice/query", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: stuCookie },
  body: JSON.stringify({ transcript: "where is robotics club" }),
});
assert.equal(clubSpecificQ.status, 200);
assert.equal(clubSpecificQ.body.intent, "club_info");
assert.match(clubSpecificQ.body.replyText, /Vignan Robotics/);
assert.ok(clubSpecificQ.body.cardData?.route?.found, "Expected campus map route for club");
console.log("11. Specific club + location OK:", clubSpecificQ.body.replyText.slice(0, 120) + "...");

const clubLeaderLogin = await req("/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ loginType: "staff", collegeId: "viit", staffId: "CLUB1", password: "club1" }),
});
assert.equal(clubLeaderLogin.status, 200);
assert.equal(clubLeaderLogin.body.profile.role, "club_leader");
const clubCookie = cookieFromSetCookie(clubLeaderLogin.headers);

// Snapshot original club data so we restore clean state after test
const origClubsRes = await req("/api/clubs?collegeId=viit");
const origCoding = origClubsRes.body.clubs.find((c) => c.id === "coding-club");

const voicePitchRes = await req("/api/clubs", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: clubCookie },
  body: JSON.stringify({
    spokenPitch: "This Friday at 4 PM we are hosting a Voice AI & Hackathon Workshop in G-03!",
    fromVoice: true,
  }),
});
assert.equal(voicePitchRes.status, 200);
assert.ok(voicePitchRes.body.club.voiceNoteUpdatedAt);

const updatedStudentCheck = await req("/api/voice/query", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: stuCookie },
  body: JSON.stringify({ transcript: "tell me about coding club" }),
});
assert.equal(updatedStudentCheck.status, 200);
assert.equal(updatedStudentCheck.body.intent, "club_info");
assert.match(updatedStudentCheck.body.replyText, /Voice AI & Hackathon Workshop/);
console.log("12. Club Leader voice announcement -> Student query OK:", updatedStudentCheck.body.replyText);

// Restore seeded club pitch cleanly
if (origCoding) {
  await req("/api/clubs", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: clubCookie },
    body: JSON.stringify({
      pitchEn: origCoding.pitchEn,
      pitchTe: origCoding.pitchTe,
      meetingDay: origCoding.meetingDay,
      meetingTime: origCoding.meetingTime,
      room: origCoding.room,
      joinOpen: origCoding.joinOpen,
    }),
  });
}

// 9. IAN Institutional Hierarchy Workflow (Student -> Coordinator -> Deputy HOD -> HOD)
const submitReqVoice = await req("/api/voice/query", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: stuCookie },
  body: JSON.stringify({ transcript: "Request On-Duty leave for AI Hackathon in G-03 tomorrow" }),
});
assert.equal(submitReqVoice.status, 200);
assert.equal(submitReqVoice.body.intent, "hierarchy_submit");
const createdReqId = submitReqVoice.body.cardData?.request?.id;
assert.ok(createdReqId, "Expected created IAN request ID");
assert.equal(submitReqVoice.body.cardData.request.status, "Submitted");
console.log("13. IAN Student Voice Submit OK:", createdReqId, submitReqVoice.body.cardData.request.status);

const coordLogin = await req("/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ loginType: "class_coordinator", collegeId: "viit", staffId: "COORD_CSE", password: "coord1" }),
});
assert.equal(coordLogin.status, 200);
assert.equal(coordLogin.body.profile.role, "class_coordinator");
const coordCookie = cookieFromSetCookie(coordLogin.headers);

const coordFwdVoice = await req("/api/voice/query", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: coordCookie },
  body: JSON.stringify({ transcript: `Forward ${createdReqId} to Deputy HOD` }),
});
assert.equal(coordFwdVoice.status, 200);
assert.equal(coordFwdVoice.body.cardData?.request?.status, "Waiting for Deputy HOD");
console.log("14. Coordinator -> Deputy HOD Forward OK:", coordFwdVoice.body.cardData.request.status);

const dhodLogin = await req("/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ loginType: "deputy_hod", collegeId: "viit", staffId: "DHOD_CSE", password: "dhod1" }),
});
assert.equal(dhodLogin.status, 200);
const dhodCookie = cookieFromSetCookie(dhodLogin.headers);

const dhodFwd = await req("/api/requests", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: dhodCookie },
  body: JSON.stringify({ action: "decide", decision: "forward", collegeId: "viit", requestId: createdReqId, remark: "Escalated to HOD for OD sanction" }),
});
assert.equal(dhodFwd.status, 200);
assert.equal(dhodFwd.body.request.status, "HOD Review");
console.log("15. Deputy HOD -> HOD Review OK:", dhodFwd.body.request.status);

const hodLogin = await req("/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ loginType: "hod", collegeId: "viit", staffId: "HOD_CSE", password: "hod1" }),
});
assert.equal(hodLogin.status, 200);
const hodCookie = cookieFromSetCookie(hodLogin.headers);

const hodApproveVoice = await req("/api/voice/query", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: hodCookie },
  body: JSON.stringify({ transcript: `Approve ${createdReqId}` }),
});
assert.equal(hodApproveVoice.status, 200);
assert.equal(hodApproveVoice.body.cardData?.request?.status, "Approved");
console.log("16. HOD Final Approval via Voice OK:", hodApproveVoice.body.cardData.request.status);

const stuStatusCheck = await req("/api/voice/query", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: stuCookie },
  body: JSON.stringify({ transcript: "Approval status ఏంటి?" }),
});
assert.equal(stuStatusCheck.status, 200);
assert.equal(stuStatusCheck.body.intent, "hierarchy_status");
assert.match(stuStatusCheck.body.replyText, /Approved/);
console.log("17. Student Status Verification OK:", stuStatusCheck.body.replyText);

// 10. RBAC Guard: Faculty (staff) & Canteen MUST NOT be able to submit academic requests
const staffSubmitBlocked = await req("/api/requests", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: staffCookie },
  body: JSON.stringify({
    action: "submit",
    collegeId: "viit",
    description: "Staff trying to submit OD letter",
  }),
});
assert.equal(staffSubmitBlocked.status, 400, "Faculty (staff) must not submit academic requests");

const canteenSubmitBlocked = await req("/api/requests", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: c1Cookie },
  body: JSON.stringify({
    action: "submit",
    collegeId: "viit",
    description: "Canteen trying to submit OD letter",
  }),
});
assert.equal(canteenSubmitBlocked.status, 400, "Canteen must not submit academic requests");

const staffVoiceSubmitBlocked = await req("/api/voice/query", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: staffCookie },
  body: JSON.stringify({ transcript: "Request On-Duty leave for AI Hackathon" }),
});
assert.equal(staffVoiceSubmitBlocked.status, 200);
assert.notEqual(staffVoiceSubmitBlocked.body.intent, "hierarchy_submit");
console.log("18. Role Guard (Faculty & Canteen cannot submit letters via API or Voice) OK");

// Clean up test IAN request so runtime store stays tidy
const delReq = await req(`/api/requests?id=${encodeURIComponent(createdReqId)}`, {
  method: "DELETE",
  headers: { Cookie: stuCookie },
});
assert.equal(delReq.status, 200, "Student creator must be able to delete test request");
console.log("19. Cleanup DELETE /api/requests OK:", createdReqId);

console.log("\n✅ ALL VOX SERVICE & VOICE CHECKS PASSED!\n");
