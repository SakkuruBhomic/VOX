import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getCollegeConfig } from "@/config";
import type {
  AcademicRequest,
  AcademicRequestStatus,
  HierarchyDecisionType,
  HierarchyWorkflowTemplate,
  UserProfile,
} from "@/types/campus";
import { analyzeAcademicRequest, type LetterEnhancementStyle } from "./requestAnalyzer";

interface HierarchyRuntimeStore {
  byCollege: Record<string, AcademicRequest[]>;
}

const memoryStore = new Map<string, AcademicRequest[]>();

function getStoreFilePath(): string {
  const localDir = path.join(process.cwd(), "data");
  try {
    fs.mkdirSync(localDir, { recursive: true });
    fs.accessSync(localDir, fs.constants.W_OK);
    return path.join(localDir, "hierarchy-requests-runtime.json");
  } catch {
    return path.join(os.tmpdir(), "vox-hierarchy-requests.json");
  }
}

function loadPersistedStore(): HierarchyRuntimeStore {
  try {
    const file = getStoreFilePath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as HierarchyRuntimeStore;
      if (parsed && typeof parsed === "object" && parsed.byCollege) {
        return parsed;
      }
    }
  } catch {
    // Fallback to config seeds
  }
  return { byCollege: {} };
}

function savePersistedStore(collegeId: string, requests: AcademicRequest[]) {
  try {
    const file = getStoreFilePath();
    const store = loadPersistedStore();
    store.byCollege[collegeId] = requests;
    fs.writeFileSync(file, JSON.stringify(store, null, 2), "utf8");
  } catch {
    // Serverless read-only fallback keeps changes in memoryStore
  }
}

function ensureCollegeRequests(collegeId: string): AcademicRequest[] {
  if (memoryStore.has(collegeId)) {
    return memoryStore.get(collegeId)!;
  }

  const persisted = loadPersistedStore();
  if (Array.isArray(persisted.byCollege[collegeId]) && persisted.byCollege[collegeId].length > 0) {
    memoryStore.set(collegeId, persisted.byCollege[collegeId]);
    return persisted.byCollege[collegeId];
  }

  const config = getCollegeConfig(collegeId);
  const seeded: AcademicRequest[] = (config.hierarchy?.seedRequests || []).map((r) => ({
    ...r,
    collegeId: config.id,
  }));
  memoryStore.set(collegeId, seeded);
  return seeded;
}

export function roleToWorkflowStage(role: UserProfile["role"]): string {
  switch (role) {
    case "class_coordinator":
      return "Class Coordinator";
    case "deputy_hod":
      return "Deputy HOD";
    case "hod":
      return "HOD";
    case "admin":
      return "Admin";
    default:
      return "Student";
  }
}

export function isOfficialHierarchyRole(role: UserProfile["role"]): boolean {
  return (
    role === "class_coordinator" ||
    role === "deputy_hod" ||
    role === "hod" ||
    role === "admin"
  );
}

export function getWorkflowTemplates(collegeId: string): HierarchyWorkflowTemplate[] {
  const cfg = getCollegeConfig(collegeId);
  return (
    cfg.hierarchy?.workflows || [
      {
        id: "technical-event",
        name: "Technical Event / Hackathon / OD",
        steps: ["Student", "Class Coordinator", "Deputy HOD", "HOD"],
      },
      {
        id: "simple-leave",
        name: "Medical / Short Leave",
        steps: ["Student", "Class Coordinator"],
      },
    ]
  );
}

export function isPendingForOfficial(request: AcademicRequest, profile: UserProfile): boolean {
  if (request.status === "Approved" || request.status === "Rejected" || request.status === "Changes Requested") {
    return false;
  }
  if (profile.role === "admin") return true;

  const activeStage = request.workflow[request.currentStageIndex];
  const myStage = roleToWorkflowStage(profile.role);
  if (activeStage !== myStage) return false;

  if (profile.role === "class_coordinator" && request.assignedCoordinatorId) {
    return request.assignedCoordinatorId.toUpperCase() === profile.id.toUpperCase();
  }
  if (profile.role === "deputy_hod" && request.assignedDeputyHODId) {
    return request.assignedDeputyHODId.toUpperCase() === profile.id.toUpperCase();
  }
  if (profile.role === "hod" && request.assignedHODId) {
    return request.assignedHODId.toUpperCase() === profile.id.toUpperCase();
  }

  return true;
}

export function canUserSeeRequest(request: AcademicRequest, profile: UserProfile): boolean {
  if (profile.role === "admin") return true;
  if (profile.role === "student" || profile.role === "club_leader") {
    return request.studentRollNo.toUpperCase() === profile.id.toUpperCase();
  }
  if (profile.role === "staff") {
    return (
      !profile.sections?.length ||
      (request.studentSection ? profile.sections.includes(request.studentSection) : false)
    );
  }
  const myStage = roleToWorkflowStage(profile.role);
  const myIdx = request.workflow.indexOf(myStage);
  if (isPendingForOfficial(request, profile)) return true;
  if (myIdx !== -1 && myIdx < request.currentStageIndex) return true;
  if (request.auditLog.some((a) => a.role === profile.role)) return true;
  return false;
}

export function listHierarchyRequests(collegeId: string, profile: UserProfile) {
  const all = ensureCollegeRequests(collegeId);
  const visible = all
    .filter((r) => canUserSeeRequest(r, profile))
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  const pendingForMe = isOfficialHierarchyRole(profile.role)
    ? all
        .filter((r) => isPendingForOfficial(r, profile))
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    : visible.filter(
        (r) =>
          r.status !== "Approved" &&
          r.status !== "Rejected"
      );

  const reviewedByMe = all.filter((r) =>
    r.auditLog.some(
      (a) => a.role === profile.role || a.actor.toUpperCase() === profile.name.toUpperCase()
    )
  );

  return {
    workflows: getWorkflowTemplates(collegeId),
    allCount: all.length,
    visible,
    pendingForMe,
    reviewedByMe,
    stats: {
      total: visible.length,
      pending: pendingForMe.length,
      approved: visible.filter((r) => r.status === "Approved").length,
      changesRequested: visible.filter((r) => r.status === "Changes Requested").length,
      rejected: visible.filter((r) => r.status === "Rejected").length,
    },
  };
}

export function previewHierarchyRequest(
  collegeId: string,
  profile: UserProfile,
  description: string,
  style: LetterEnhancementStyle = "balanced"
) {
  return analyzeAcademicRequest(collegeId, description, profile, style);
}

export function createHierarchyRequest(
  collegeId: string,
  profile: UserProfile,
  input: {
    description: string;
    title?: string;
    category?: string;
    generatedLetter?: string;
    workflow?: string[];
    urgency?: AcademicRequest["urgency"];
    style?: LetterEnhancementStyle;
  }
): AcademicRequest {
  if (profile.role !== "student" && profile.role !== "club_leader") {
    throw new Error(
      "Only Students and Club Leaders can submit academic permission or leave requests."
    );
  }
  const desc = String(input.description || "").trim();
  if (!desc) {
    throw new Error("Request description is required.");
  }

  const analysis = analyzeAcademicRequest(
    collegeId,
    desc,
    profile,
    input.style || "balanced"
  );
  const requests = ensureCollegeRequests(collegeId);
  const now = new Date().toISOString();
  const nextNumber = requests.length + 1;
  const prefix = getCollegeConfig(collegeId).shortName.toUpperCase();
  const id = `IAN-${prefix}-${String(nextNumber).padStart(3, "0")}`;

  const workflow =
    Array.isArray(input.workflow) && input.workflow.length >= 2
      ? input.workflow
      : analysis.workflow;

  const timeline = workflow.map((stage, idx) => ({
    label: idx === 0 ? "Student Submitted" : `${stage} Review`,
    timestamp: idx === 0 ? now : "",
    completed: idx === 0,
  }));

  const created: AcademicRequest = {
    id,
    collegeId,
    title: input.title?.trim() || analysis.title,
    studentName: profile.name,
    studentRollNo: profile.id,
    studentDepartment: profile.department || "CSE",
    studentSection: profile.section || "CSE-A",
    submitterRole: profile.role === "club_leader" ? "club_leader" : "student",
    category: input.category?.trim() || analysis.category,
    description: desc,
    aiSummary: analysis.summary,
    generatedLetter: input.generatedLetter?.trim() || analysis.generatedLetter,
    status: "Submitted",
    currentStageIndex: 1, // First approver stage (Class Coordinator)
    workflow,
    urgency: input.urgency || analysis.urgency,
    extractedData: analysis.extractedData,
    assignedCoordinatorId: analysis.routing.coordinatorId,
    assignedCoordinatorName: analysis.routing.coordinatorName,
    assignedDeputyHODId: analysis.routing.deputyHODId,
    assignedDeputyHODName: analysis.routing.deputyHODName,
    assignedHODId: analysis.routing.hodId,
    assignedHODName: analysis.routing.hodName,
    comments: [
      {
        author: profile.name,
        role: profile.role,
        text: `Submitted through institutional channel -> ${analysis.routing.coordinatorName}.`,
        timestamp: now,
      },
    ],
    timeline,
    auditLog: [
      {
        actor: profile.name,
        role: profile.role,
        action: "Submitted",
        remark: `Initiated ${workflow.join(" -> ")} workflow`,
        timestamp: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  requests.unshift(created);
  memoryStore.set(collegeId, requests);
  savePersistedStore(collegeId, requests);
  return created;
}

export function decideHierarchyRequest(
  collegeId: string,
  profile: UserProfile,
  requestId: string,
  decision: HierarchyDecisionType,
  remark?: string
): AcademicRequest {
  if (!isOfficialHierarchyRole(profile.role)) {
    throw new Error("Only Class Coordinators, Deputy HODs, HODs, or Admins can review requests.");
  }

  const requests = ensureCollegeRequests(collegeId);
  const idx = requests.findIndex(
    (r) => r.id.toUpperCase() === String(requestId || "").trim().toUpperCase()
  );
  if (idx < 0) {
    throw new Error(`Request "${requestId}" not found.`);
  }

  const req = requests[idx];
  if (req.status === "Approved" || req.status === "Rejected") {
    throw new Error(`Request ${req.id} is already finalized (${req.status}).`);
  }
  if (!isPendingForOfficial(req, profile)) {
    const activeStage = req.workflow[req.currentStageIndex] || req.status;
    throw new Error(
      `Request ${req.id} is currently awaiting ${activeStage}, not ${roleToWorkflowStage(profile.role)}.`
    );
  }

  const cleanRemark = String(remark || "").trim();
  if ((decision === "changes" || decision === "reject") && !cleanRemark) {
    throw new Error("Please include a short remark explaining why changes or rejection are needed.");
  }

  const now = new Date().toISOString();
  const stageLabel = roleToWorkflowStage(profile.role);
  const updated: AcademicRequest = {
    ...req,
    comments: [...req.comments],
    timeline: req.timeline.map((t) => ({ ...t })),
    auditLog: [...req.auditLog],
    updatedAt: now,
  };

  if (decision === "approve") {
    updated.status = "Approved";
    updated.currentStageIndex = updated.workflow.length;
    updated.timeline = updated.timeline.map((t, tIdx) => ({
      ...t,
      completed: true,
      timestamp: t.timestamp || now,
      label:
        tIdx === req.currentStageIndex
          ? `${req.workflow[tIdx]} Approved`
          : t.label,
    }));
    const note =
      cleanRemark ||
      `Approved directly by ${stageLabel} (${profile.name}) within sanction authority.`;
    updated.comments.push({
      author: profile.name,
      role: profile.role,
      text: note,
      timestamp: now,
    });
    updated.auditLog.push({
      actor: profile.name,
      role: profile.role,
      action: "Approved",
      remark: note,
      timestamp: now,
    });
  } else if (decision === "forward") {
    const nextIdx = req.currentStageIndex + 1;
    if (nextIdx >= req.workflow.length) {
      throw new Error("Already at final approval authority (HOD); approve or reject instead.");
    }
    const nextStage = req.workflow[nextIdx];
    const nextStatus: AcademicRequestStatus =
      nextStage === "Deputy HOD"
        ? "Waiting for Deputy HOD"
        : nextStage === "HOD"
          ? "HOD Review"
          : "Submitted";

    updated.status = nextStatus;
    updated.currentStageIndex = nextIdx;
    updated.timeline = updated.timeline.map((t, tIdx) =>
      tIdx <= req.currentStageIndex
        ? {
            ...t,
            completed: true,
            timestamp: t.timestamp || now,
            label:
              tIdx === req.currentStageIndex
                ? `${req.workflow[tIdx]} Forwarded`
                : t.label,
          }
        : t
    );

    const note =
      cleanRemark ||
      `Forwarded from ${stageLabel} to ${nextStage} (requires higher authority sanction).`;
    updated.comments.push({
      author: profile.name,
      role: profile.role,
      text: note,
      timestamp: now,
    });
    updated.auditLog.push({
      actor: profile.name,
      role: profile.role,
      action: "Forwarded",
      remark: note,
      timestamp: now,
    });
  } else if (decision === "changes") {
    updated.status = "Changes Requested";
    updated.comments.push({
      author: profile.name,
      role: profile.role,
      text: `Changes requested by ${stageLabel}: ${cleanRemark}`,
      timestamp: now,
    });
    updated.auditLog.push({
      actor: profile.name,
      role: profile.role,
      action: "Changes Requested",
      remark: cleanRemark,
      timestamp: now,
    });
  } else if (decision === "reject") {
    updated.status = "Rejected";
    updated.timeline = updated.timeline.map((t, tIdx) =>
      tIdx === req.currentStageIndex
        ? { ...t, completed: true, timestamp: now, label: `${req.workflow[tIdx]} Rejected` }
        : t
    );
    updated.comments.push({
      author: profile.name,
      role: profile.role,
      text: `Rejected by ${stageLabel}: ${cleanRemark}`,
      timestamp: now,
    });
    updated.auditLog.push({
      actor: profile.name,
      role: profile.role,
      action: "Rejected",
      remark: cleanRemark,
      timestamp: now,
    });
  }

  requests[idx] = updated;
  memoryStore.set(collegeId, requests);
  savePersistedStore(collegeId, requests);
  return updated;
}

export function resubmitHierarchyRequest(
  collegeId: string,
  profile: UserProfile,
  requestId: string,
  revisedDescription: string
): AcademicRequest {
  const requests = ensureCollegeRequests(collegeId);
  const idx = requests.findIndex(
    (r) => r.id.toUpperCase() === String(requestId || "").trim().toUpperCase()
  );
  if (idx < 0) throw new Error(`Request "${requestId}" not found.`);

  const req = requests[idx];
  if (req.studentRollNo.toUpperCase() !== profile.id.toUpperCase()) {
    throw new Error("You can only revise your own requests.");
  }
  if (req.status !== "Changes Requested") {
    throw new Error("Only requests with status 'Changes Requested' can be resubmitted.");
  }

  const analysis = analyzeAcademicRequest(collegeId, revisedDescription, profile, "formal");
  const now = new Date().toISOString();
  const updated: AcademicRequest = {
    ...req,
    description: revisedDescription.trim(),
    aiSummary: analysis.summary,
    generatedLetter: analysis.generatedLetter,
    status: "Submitted",
    currentStageIndex: 1,
    comments: [
      ...req.comments,
      {
        author: profile.name,
        role: profile.role,
        text: "Revised & resubmitted through Class Coordinator.",
        timestamp: now,
      },
    ],
    auditLog: [
      ...req.auditLog,
      {
        actor: profile.name,
        role: profile.role,
        action: "Resubmitted",
        remark: revisedDescription.trim().slice(0, 120),
        timestamp: now,
      },
    ],
    updatedAt: now,
  };

  requests[idx] = updated;
  memoryStore.set(collegeId, requests);
  savePersistedStore(collegeId, requests);
  return updated;
}

export function findRequestByQuery(
  requests: AcademicRequest[],
  transcript: string
): AcademicRequest | null {
  const idMatch = transcript.match(/\bian-[a-z0-9-]+/i);
  if (idMatch) {
    const found = requests.find(
      (r) => r.id.toLowerCase() === idMatch[0].toLowerCase()
    );
    if (found) return found;
  }
  const lower = transcript.toLowerCase();
  const keywordMatch = requests.find(
    (r) =>
      lower.includes(r.title.toLowerCase()) ||
      lower.includes(r.category.toLowerCase().split(" ")[0]) ||
      lower.includes(r.studentRollNo.toLowerCase())
  );
  return keywordMatch || requests[0] || null;
}

export function deleteHierarchyRequest(
  collegeId: string,
  profile: UserProfile,
  requestId: string
): boolean {
  const requests = ensureCollegeRequests(collegeId);
  const idx = requests.findIndex(
    (r) => r.id.toUpperCase() === String(requestId || "").trim().toUpperCase()
  );
  if (idx < 0) return false;
  const req = requests[idx];
  const isOwner = req.studentRollNo.toUpperCase() === profile.id.toUpperCase();
  if (!isOwner && profile.role !== "admin") {
    throw new Error("Only the submitter or Admin can remove a request.");
  }
  requests.splice(idx, 1);
  memoryStore.set(collegeId, requests);
  savePersistedStore(collegeId, requests);
  return true;
}
