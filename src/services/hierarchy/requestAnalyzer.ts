import { getCollegeConfig } from "@/config";
import type { SectionHierarchyRouting, UserProfile } from "@/types/campus";

export type LetterEnhancementStyle = "balanced" | "formal" | "academic" | "urgent";

export interface AnalyzedAcademicRequest {
  category: string;
  title: string;
  summary: string;
  urgency: "Low" | "Medium" | "High" | "Urgent";
  workflow: string[];
  extractedData: Record<string, string>;
  generatedLetter: string;
  routing: SectionHierarchyRouting;
}

function resolveRoutingForProfile(
  collegeId: string,
  profile: UserProfile
): SectionHierarchyRouting {
  const config = getCollegeConfig(collegeId);
  const bySection = config.hierarchy?.officialRouting?.bySection || {};
  const sectionKey = profile.section || "";
  if (sectionKey && bySection[sectionKey]) {
    return bySection[sectionKey];
  }
  if (config.hierarchy?.officialRouting?.defaultChain) {
    return config.hierarchy.officialRouting.defaultChain;
  }
  return {
    coordinatorId: "COORD_CSE",
    coordinatorName: "Section Class Coordinator",
    deputyHODId: "DHOD_CSE",
    deputyHODName: "Department Deputy HOD",
    hodId: "HOD_CSE",
    hodName: "Head of Department (HOD)",
  };
}

export function analyzeAcademicRequest(
  collegeId: string,
  rawText: string,
  profile: UserProfile,
  style: LetterEnhancementStyle = "balanced"
): AnalyzedAcademicRequest {
  const config = getCollegeConfig(collegeId);
  const text = String(rawText || "").trim();
  const lower = text.toLowerCase();
  const routing = resolveRoutingForProfile(collegeId, profile);

  const categories = [
    {
      key: "Hackathon & Coding Competition",
      workflow: ["Student", "Class Coordinator", "Deputy HOD", "HOD"],
      regex: /(hackathon|codeathon|coding\s+contest|hackathon|హ్యాకథాన్)/i,
    },
    {
      key: "Technical Workshop & Seminar",
      workflow: ["Student", "Class Coordinator", "Deputy HOD", "HOD"],
      regex: /(workshop|bootcamp|seminar|symposium|expo|వర్క్‌షాప్)/i,
    },
    {
      key: "Industrial Visit & Field Study",
      workflow: ["Student", "Class Coordinator", "Deputy HOD", "HOD"],
      regex: /(industrial\s+visit|industry\s+tour|field\s+trip|plant\s+visit)/i,
    },
    {
      key: "On-Duty (OD) Permission",
      workflow: ["Student", "Class Coordinator", "Deputy HOD", "HOD"],
      regex: /(on-duty|on\s+duty|\bod\b|duty\s+leave|competition|represent)/i,
    },
    {
      key: "Club Event & Venue Booking",
      workflow: ["Student", "Class Coordinator", "Deputy HOD", "HOD"],
      regex: /(club\s+event|club\s+activity|auditorium|cultural|showcase|క్లబ్)/i,
    },
    {
      key: "Medical Leave",
      workflow: ["Student", "Class Coordinator"],
      regex: /(medical|sick|hospital|fever|illness|doctor|health|మెడికల్|జ్వరం)/i,
    },
    {
      key: "Personal / Short Leave",
      workflow: ["Student", "Class Coordinator"],
      regex: /(leave|absence|family|function|permission|సెలవు|లీవ్|రాకపోతే)/i,
    },
  ];

  const matchedCat = categories.find((c) => c.regex.test(lower));
  const category = matchedCat?.key || "Academic Permission & OD Sanction";
  const workflow =
    matchedCat?.workflow || ["Student", "Class Coordinator", "Deputy HOD", "HOD"];

  const participantsMatch =
    /(\d{1,4})\s*(?:students?|participants?|members?|delegates?|attendees?)/i.exec(text);
  const countParticipants = participantsMatch ? participantsMatch[1] : "1";

  const dateMatch =
    /(\d{1,2}(?:st|nd|rd|th)?\s+(?:to|-)\s*\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*|\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*(?:\s+\d{4})?|\b(?:tomorrow|today|tmrw|రేపు|ఈ\s*రోజు)\b|\bfor\s+\d+\s+days?\b|\b\d+\s*(?:days?|రోజులు)\b)/i.exec(
      text
    );
  const dateLabel = dateMatch ? dateMatch[1] : "Upcoming Academic Schedule";

  const venueMatch =
    /(g-?0[2-4]|ab-?0[2-4]|ef-?0[2-4]|[a-f]-?[2-4][1-4]|aryabatta|auditorium|seminar\s+hall|library|iit\s+[a-z]+|nit\s+[a-z]+|vit)/i.exec(
      text
    );
  const venue = venueMatch ? venueMatch[0].toUpperCase() : "Academic Campus / Designated Hall";

  const budgetMatch = /(?:₹|inr|rs\.?|rupees?)\s*([\d,]+)/i.exec(text);
  const budget = budgetMatch ? `₹${budgetMatch[1]}` : "Nil / Self-Funded";

  let urgency: AnalyzedAcademicRequest["urgency"] = "Medium";
  if (
    style === "urgent" ||
    /(tomorrow|today|urgent|emergency|immediate|asap|రేపు|అర్జెంట్)/i.test(lower)
  ) {
    urgency = "Urgent";
  } else if (budgetMatch || /hackathon|on-duty|on duty/i.test(lower)) {
    urgency = "High";
  } else if (/next month|tentative/i.test(lower)) {
    urgency = "Low";
  }

  let title = `${category} Request`;
  if (/hackathon/i.test(lower)) {
    title = `Hackathon Permission (${venue})`;
  } else if (/workshop|seminar|expo/i.test(lower)) {
    title = `Technical Workshop / Event at ${venue}`;
  } else if (/industrial visit/i.test(lower)) {
    title = `Industrial Visit Approval`;
  } else if (/medical/i.test(lower)) {
    title = `Medical Leave Application (${dateLabel})`;
  } else if (/club|auditorium/i.test(lower)) {
    title = `Club Activity & Venue Sanction (${venue})`;
  } else if (/on-duty|on duty|\bod\b/i.test(lower)) {
    title = `On-Duty (OD) Attendance Exemption`;
  } else if (/leave|సెలవు|లీవ్/i.test(lower)) {
    title = `Student Leave Application (${dateLabel})`;
  } else if (text.length >= 6 && text.length <= 64) {
    title = text.charAt(0).toUpperCase() + text.slice(1);
  }

  const sectionLabel = profile.section || `${profile.department || "CSE"}`;
  const deptLabel = profile.department || "Computer Science & Engineering";
  const currentDate = new Date().toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const introByStyle =
    style === "urgent"
      ? `[EXPEDITED REVIEW REQUESTED] I respectfully submit this time-sensitive application for ${title} scheduled on ${dateLabel}.`
      : style === "formal"
        ? `I have the honour to submit this formal institutional application requesting official sanction for ${title}.`
        : `I respectfully submit this application through the ${config.shortName} academic channel seeking permission for ${title}.`;

  const generatedLetter = `To
${routing.coordinatorName}
Class Coordinator (${sectionLabel})
${config.name}

Through: ${workflow.slice(1).join(" -> ")}

Subject: Application for ${category} — ${title}

Respected Sir / Madam,

${introByStyle}

Details of Request:
• Student / Applicant: ${profile.name} (${profile.id}), ${deptLabel} (${sectionLabel})
• Category: ${category}
• Schedule / Duration: ${dateLabel}
• Venue / Activity: ${venue}
• Participants: ${countParticipants} student(s)
• Budget Estimate: ${budget}
• Summary: ${text}

I assure you that all coursework, assignments, and laboratory practicals during this period will be duly compensated as per department guidelines.

Kindly grant approval or forward through the institutional hierarchy as applicable.

Yours sincerely,
${profile.name} (${profile.id})
Date: ${currentDate}`;

  return {
    category,
    title,
    summary: `${category} for ${profile.name} (${profile.id}) • ${dateLabel} • Routed via ${workflow.slice(1).join(" -> ")}`,
    urgency,
    workflow,
    extractedData: {
      Category: category,
      Schedule: dateLabel,
      Venue: venue,
      Participants: countParticipants,
      Budget: budget,
      Coordinator: routing.coordinatorName,
      "Deputy HOD": routing.deputyHODName,
      HOD: routing.hodName,
    },
    generatedLetter,
    routing,
  };
}
