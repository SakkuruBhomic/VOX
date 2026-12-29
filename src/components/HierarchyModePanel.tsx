"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Clock3,
  FileText,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import type {
  AcademicRequest,
  AcademicRequestStatus,
  HierarchyDecisionType,
  HierarchyWorkflowTemplate,
  UserProfile,
} from "@/types/campus";

interface HierarchyStats {
  total: number;
  pending: number;
  approved: number;
  changesRequested: number;
  rejected: number;
}

interface HierarchyModePanelProps {
  profile: UserProfile;
}

interface PreviewAnalysis {
  category: string;
  title: string;
  summary: string;
  urgency: AcademicRequest["urgency"];
  workflow: string[];
  extractedData: Record<string, string>;
  generatedLetter: string;
}

const PRESET_REQUESTS = [
  {
    label: "AI Hackathon OD",
    text: "I want to participate in a 2-day AI Hackathon in G-03 Aryabatta Center for 120 participants tomorrow. Need projector and On-Duty permission.",
  },
  {
    label: "Medical Leave",
    text: "Requesting medical leave for 3 days due to fever and doctor consultation. Attendance compensation will be completed.",
  },
  {
    label: "Industrial Visit",
    text: "We propose an industrial visit to Smart Grid Power Plant for 45 students with faculty supervision next week.",
  },
  {
    label: "Club Event Venue",
    text: "Requesting G-03 / Vignan Auditorium permission this Friday 4 PM for student coding & robotics showcase.",
  },
];

function statusPillClass(status: AcademicRequestStatus): string {
  if (status === "Approved") return "safe";
  if (status === "Rejected") return "crit";
  if (status === "Changes Requested" || status === "Waiting for Deputy HOD" || status === "HOD Review") {
    return "warn";
  }
  return "teal";
}

function isOfficialRole(role: UserProfile["role"]): boolean {
  return (
    role === "class_coordinator" ||
    role === "deputy_hod" ||
    role === "hod" ||
    role === "admin"
  );
}

export default function HierarchyModePanel({ profile }: HierarchyModePanelProps) {
  const isOfficial = isOfficialRole(profile.role);
  const canSubmitRequest = profile.role === "student" || profile.role === "club_leader";
  const isFacultyObserver = profile.role === "staff";
  const isCanteenRole = profile.role === "canteen";

  const [loading, setLoading] = useState(true);
  const [workflows, setWorkflows] = useState<HierarchyWorkflowTemplate[]>([]);
  const [visibleRequests, setVisibleRequests] = useState<AcademicRequest[]>([]);
  const [pendingForMe, setPendingForMe] = useState<AcademicRequest[]>([]);
  const [reviewedByMe, setReviewedByMe] = useState<AcademicRequest[]>([]);
  const [stats, setStats] = useState<HierarchyStats>({
    total: 0,
    pending: 0,
    approved: 0,
    changesRequested: 0,
    rejected: 0,
  });

  // View controls
  const [studentView, setStudentView] = useState<"list" | "new">("list");
  const [officialFilter, setOfficialFilter] = useState<"pending" | "all" | "reviewed">("pending");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Student / Club Leader composer state
  const [rawPrompt, setRawPrompt] = useState(PRESET_REQUESTS[0].text);
  const [style, setStyle] = useState<"balanced" | "formal" | "urgent">("balanced");
  const [preview, setPreview] = useState<PreviewAnalysis | null>(null);
  const [editableLetter, setEditableLetter] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [recording, setRecording] = useState(false);

  // Revision / Decision state
  const [remarkMap, setRemarkMap] = useState<Record<string, string>>({});
  const [reviseMap, setReviseMap] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    try {
      const res = await fetch(`/api/requests?collegeId=${encodeURIComponent(profile.collegeId)}`);
      const data = await res.json();
      if (res.ok) {
        setWorkflows(data.workflows || []);
        setVisibleRequests(data.visible || []);
        setPendingForMe(data.pendingForMe || []);
        setReviewedByMe(data.reviewedByMe || []);
        if (data.stats) setStats(data.stats);
      }
    } finally {
      setLoading(false);
    }
  }, [profile.collegeId]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const runPreview = useCallback(
    async (text: string, targetStyle: "balanced" | "formal" | "urgent") => {
      if (!text.trim()) return;
      setAnalyzing(true);
      try {
        const res = await fetch("/api/requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "preview",
            collegeId: profile.collegeId,
            description: text.trim(),
            style: targetStyle,
          }),
        });
        const data = await res.json();
        if (res.ok && data.analysis) {
          setPreview(data.analysis);
          setEditableLetter(data.analysis.generatedLetter);
        }
      } finally {
        setAnalyzing(false);
      }
    },
    [profile.collegeId]
  );

  useEffect(() => {
    if (canSubmitRequest && studentView === "new" && !preview) {
      runPreview(rawPrompt, style);
    }
  }, [canSubmitRequest, studentView, preview, rawPrompt, style, runPreview]);

  async function handleSubmitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!rawPrompt.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "submit",
          collegeId: profile.collegeId,
          description: rawPrompt.trim(),
          title: preview?.title,
          category: preview?.category,
          generatedLetter: editableLetter || preview?.generatedLetter,
          workflow: preview?.workflow,
          urgency: preview?.urgency,
          style,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not submit request.");
        return;
      }
      setFeedback(
        `Submitted ${data.request.id} to Class Coordinator (${data.request.assignedCoordinatorName || "Assigned Coordinator"}).`
      );
      setStudentView("list");
      setExpandedId(data.request.id);
      await loadRequests();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecision(requestId: string, decision: HierarchyDecisionType) {
    const remark = remarkMap[requestId] || "";
    if ((decision === "changes" || decision === "reject") && !remark.trim()) {
      setErrorMsg("Enter a short remark before requesting changes or rejecting.");
      return;
    }
    setBusyId(requestId);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "decide",
          collegeId: profile.collegeId,
          requestId,
          decision,
          remark: remark.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Decision failed.");
        return;
      }
      setFeedback(`${data.request.id} -> ${data.request.status}`);
      await loadRequests();
    } finally {
      setBusyId(null);
    }
  }

  async function handleResubmit(requestId: string, fallbackDesc: string) {
    const revised = (reviseMap[requestId] ?? fallbackDesc).trim();
    if (!revised) return;
    setBusyId(requestId);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "resubmit",
          collegeId: profile.collegeId,
          requestId,
          description: revised,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Resubmit failed.");
        return;
      }
      setFeedback(`${data.request.id} revised & resubmitted to Class Coordinator.`);
      await loadRequests();
    } finally {
      setBusyId(null);
    }
  }

  async function handleSpeakDraft() {
    if (recording) return;
    setErrorMsg(null);
    if (!window.isSecureContext && !/^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname)) {
      setErrorMsg("Voice drafting requires HTTPS on mobile. Type your request below.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(
        (m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)
      );
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      setRecording(true);
      setFeedback("Listening… speak your permission or leave request.");

      let ctx: AudioContext | null = null;
      let raf: number | null = null;
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        ctx = new AudioCtx();
        if (ctx.state === "suspended") ctx.resume().catch(() => {});
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const td = new Uint8Array(analyser.fftSize);
        let heard = false;
        let speechMs = 0;
        let silenceMs = 0;
        let lastT = performance.now();
        const loop = () => {
          if (recorder.state !== "recording") return;
          const now = performance.now();
          const dt = now - lastT;
          lastT = now;
          analyser.getByteTimeDomainData(td);
          let sum = 0;
          for (let i = 0; i < td.length; i++) {
            const v = (td[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / td.length);
          if (rms > 0.018) {
            speechMs += dt;
            silenceMs = 0;
            if (speechMs >= 120) heard = true;
          } else if (heard && rms <= 0.015) {
            silenceMs += dt;
            if (silenceMs >= 1000) {
              recorder.stop();
              return;
            }
          }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch {
        // Ignore visualizer failure
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = async () => {
        if (raf) cancelAnimationFrame(raf);
        if (ctx) ctx.close().catch(() => {});
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        const recMime = recorder.mimeType || preferredMime || "audio/webm";
        const cleanMime = recMime.split(";")[0].trim().toLowerCase();
        const ext = cleanMime.includes("mp4") ? "mp4" : cleanMime.includes("ogg") ? "ogg" : "webm";
        const form = new FormData();
        form.append("file", new Blob(chunks, { type: recMime }), `req.${ext}`);
        form.append("mimeType", cleanMime);
        try {
          const stt = await fetch("/api/voice/stt", { method: "POST", body: form }).then((r) => r.json());
          if (stt.success && stt.transcript) {
            setRawPrompt(stt.transcript);
            setFeedback(`Heard: "${stt.transcript}" — AI formal letter generated below.`);
            await runPreview(stt.transcript, style);
          } else {
            setErrorMsg(stt.error || "Could not transcribe request.");
          }
        } catch {
          setErrorMsg("Speech transcription failed.");
        }
      };

      recorder.start();
      setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, 12_000);
    } catch {
      setErrorMsg("Microphone permission unavailable.");
      setRecording(false);
    }
  }

  const displayedList = isOfficial
    ? officialFilter === "pending"
      ? pendingForMe
      : officialFilter === "reviewed"
        ? reviewedByMe
        : visibleRequests
    : visibleRequests;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.95rem" }}>
      {/* IAN Hierarchy Overview Banner */}
      <div
        className="cm-card-sm"
        style={{
          borderColor: "var(--warn)",
          background: "var(--warn-soft)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.65rem",
            flexWrap: "wrap",
          }}
        >
          <div>
            <span className="cm-pill warn" style={{ marginBottom: "0.3rem" }}>
              <ShieldCheck size={12} /> IAN Institutional Hierarchy Mode
            </span>
            <h3 style={{ fontSize: "0.98rem", fontWeight: 800, margin: 0 }}>
              {isOfficial
                ? `${profile.title || profile.role.toUpperCase()} Review Desk`
                : isFacultyObserver
                  ? "Faculty Section Approvals (Read-Only Monitor)"
                  : isCanteenRole
                    ? "Campus Approvals Overview"
                    : "Academic Approval & OD Request Desk"}
            </h3>
            <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
              {isFacultyObserver
                ? `Monitoring ${(profile.sections || []).join(", ") || "assigned"} section requests • Switch to Class Coordinator to approve or forward`
                : "Routing Chain: Student → Class Coordinator → Deputy HOD → HOD"}
            </div>
          </div>

          {canSubmitRequest && (
            <div style={{ display: "flex", gap: "0.35rem" }}>
              <button
                type="button"
                className={`cm-btn ${studentView === "list" ? "cm-btn-primary" : ""}`}
                style={{ height: "34px", fontSize: "0.76rem" }}
                onClick={() => setStudentView("list")}
              >
                <FileText size={14} /> My Requests ({stats.total})
              </button>
              <button
                type="button"
                className={`cm-btn ${studentView === "new" ? "cm-btn-primary" : ""}`}
                style={{ height: "34px", fontSize: "0.76rem" }}
                onClick={() => setStudentView("new")}
              >
                <Sparkles size={14} /> + New Request
              </button>
            </div>
          )}
        </div>

        {/* KPI Strip */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(105px, 1fr))",
            gap: "0.5rem",
            marginTop: "0.75rem",
          }}
        >
          <div className="cm-card-sm" style={{ padding: "0.55rem 0.7rem" }}>
            <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", fontWeight: 700 }}>
              {isOfficial ? "PENDING DESK" : isFacultyObserver ? "IN PROGRESS" : "SUBMITTED"}
            </div>
            <div className="mono" style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--warn)" }}>
              {stats.pending}
            </div>
          </div>
          <div className="cm-card-sm" style={{ padding: "0.55rem 0.7rem" }}>
            <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", fontWeight: 700 }}>
              APPROVED
            </div>
            <div className="mono" style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--safe)" }}>
              {stats.approved}
            </div>
          </div>
          <div className="cm-card-sm" style={{ padding: "0.55rem 0.7rem" }}>
            <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", fontWeight: 700 }}>
              CHANGES NEEDED
            </div>
            <div className="mono" style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--accent)" }}>
              {stats.changesRequested}
            </div>
          </div>
          <div className="cm-card-sm" style={{ padding: "0.55rem 0.7rem" }}>
            <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", fontWeight: 700 }}>
              TOTAL VISIBLE
            </div>
            <div className="mono" style={{ fontSize: "1.15rem", fontWeight: 800 }}>
              {stats.total}
            </div>
          </div>
        </div>
      </div>

      {feedback && (
        <div className="cm-pill safe" style={{ borderRadius: "10px", padding: "0.55rem 0.8rem" }}>
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="cm-pill crit" style={{ borderRadius: "10px", padding: "0.55rem 0.8rem" }}>
          {errorMsg}
        </div>
      )}

      {/* STUDENT / CLUB LEADER: NEW REQUEST COMPOSER */}
      {canSubmitRequest && studentView === "new" && (
        <form className="cm-card-sm" onSubmit={handleSubmitRequest} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
            <strong style={{ fontSize: "0.9rem" }}>Describe Permission / Leave Request</strong>
            <button
              type="button"
              className={`cm-btn ${recording ? "cm-btn-danger" : "cm-btn-teal"}`}
              style={{ height: "34px", fontSize: "0.76rem" }}
              onClick={handleSpeakDraft}
            >
              {recording ? <MicOff size={14} /> : <Mic size={14} />}
              {recording ? "Recording…" : "Speak Request"}
            </button>
          </div>

          <div className="prompt-chips">
            {PRESET_REQUESTS.map((p) => (
              <button
                key={p.label}
                type="button"
                className="prompt-chip"
                onClick={() => {
                  setRawPrompt(p.text);
                  runPreview(p.text, style);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>

          <textarea
            className="cm-input"
            style={{ height: "76px", padding: "0.6rem 0.8rem", fontSize: "0.84rem", resize: "vertical" }}
            value={rawPrompt}
            onChange={(e) => setRawPrompt(e.target.value)}
            placeholder="Describe hackathon, workshop, OD leave, medical leave, or club venue…"
          />

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.45rem" }}>
            <div style={{ display: "flex", gap: "0.35rem" }}>
              {(["balanced", "formal", "urgent"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`cm-btn ${style === s ? "cm-btn-primary" : ""}`}
                  style={{ height: "30px", fontSize: "0.72rem", textTransform: "capitalize" }}
                  onClick={() => {
                    setStyle(s);
                    runPreview(rawPrompt, s);
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="cm-btn"
              style={{ height: "32px", fontSize: "0.75rem" }}
              disabled={analyzing}
              onClick={() => runPreview(rawPrompt, style)}
            >
              <Sparkles size={13} /> {analyzing ? "Analyzing…" : "Regenerate AI Letter"}
            </button>
          </div>

          {preview && (
            <>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", alignItems: "center" }}>
                <span className="cm-pill teal">{preview.category}</span>
                <span className={`cm-pill ${preview.urgency === "Urgent" ? "crit" : "warn"}`}>
                  Urgency: {preview.urgency}
                </span>
                {preview.workflow.map((w, idx) => (
                  <React.Fragment key={w}>
                    <span className={`cm-pill ${idx <= 1 ? "safe" : ""}`}>{w}</span>
                    {idx < preview.workflow.length - 1 && <ArrowRight size={12} />}
                  </React.Fragment>
                ))}
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.74rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: "0.3rem" }}>
                  AI-Generated Formal Institutional Letter (Editable)
                </label>
                <textarea
                  className="cm-input mono"
                  style={{ height: "160px", padding: "0.65rem 0.75rem", fontSize: "0.76rem", lineHeight: 1.45, resize: "vertical" }}
                  value={editableLetter}
                  onChange={(e) => setEditableLetter(e.target.value)}
                />
              </div>
            </>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="cm-btn cm-btn-primary"
            style={{ height: "42px" }}
          >
            <Send size={15} /> {submitting ? "Routing Through Hierarchy…" : "Submit Through IAN Hierarchy"}
          </button>
        </form>
      )}

      {/* OFFICIAL FILTER TABS */}
      {isOfficial && (
        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className={`cm-btn ${officialFilter === "pending" ? "cm-btn-primary" : ""}`}
            style={{ height: "32px", fontSize: "0.75rem" }}
            onClick={() => setOfficialFilter("pending")}
          >
            <Clock3 size={13} /> Pending My Desk ({pendingForMe.length})
          </button>
          <button
            type="button"
            className={`cm-btn ${officialFilter === "all" ? "cm-btn-primary" : ""}`}
            style={{ height: "32px", fontSize: "0.75rem" }}
            onClick={() => setOfficialFilter("all")}
          >
            All Visible ({visibleRequests.length})
          </button>
          <button
            type="button"
            className={`cm-btn ${officialFilter === "reviewed" ? "cm-btn-primary" : ""}`}
            style={{ height: "32px", fontSize: "0.75rem" }}
            onClick={() => setOfficialFilter("reviewed")}
          >
            Reviewed by Me ({reviewedByMe.length})
          </button>
        </div>
      )}

      {/* CANTEEN INFO NOTICE */}
      {isCanteenRole && (
        <div className="cm-card-sm" style={{ fontSize: "0.84rem", color: "var(--text-secondary)" }}>
          Canteen accounts manage menus and pricing in <strong>Campus Mode</strong> and do not submit or approve academic hierarchy requests.
        </div>
      )}

      {/* REQUEST CARDS WITH APPROVAL ROUTE + TIMELINE + ACTIONS */}
      {(isOfficial || isFacultyObserver || (canSubmitRequest && studentView === "list")) && (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          {loading ? (
            <div className="cm-card-sm" style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
              Loading hierarchy requests…
            </div>
          ) : displayedList.length === 0 ? (
            <div className="cm-card-sm" style={{ fontSize: "0.84rem", color: "var(--text-muted)", textAlign: "center" }}>
              {isOfficial
                ? "No requests waiting on this desk right now."
                : isFacultyObserver
                  ? "No approval requests for your assigned sections yet."
                  : "No hierarchy requests yet. Click '+ New Request' or speak to submit one!"}
            </div>
          ) : (
            displayedList.map((req) => {
              const isExpanded = expandedId === req.id;
              const isFinal = req.status === "Approved" || req.status === "Rejected";
              const canForward =
                isOfficial &&
                !isFinal &&
                req.currentStageIndex < req.workflow.length - 1;
              const nextStageName = req.workflow[req.currentStageIndex + 1];
              const isMyTurn =
                isOfficial &&
                pendingForMe.some((p) => p.id === req.id);

              return (
                <div key={req.id} className="cm-card-sm" style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                  {/* Header row */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem", flexWrap: "wrap" }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                        <span className="cm-pill mono">{req.id}</span>
                        <strong style={{ fontSize: "0.94rem" }}>{req.title}</strong>
                        <span className={`cm-pill ${statusPillClass(req.status)}`}>{req.status}</span>
                        <span className={`cm-pill ${req.urgency === "Urgent" ? "crit" : ""}`}>
                          {req.urgency}
                        </span>
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                        {req.studentName} ({req.studentRollNo}) • {req.studentSection || req.studentDepartment} • {req.category}
                      </div>
                    </div>

                    <button
                      type="button"
                      className="cm-btn"
                      style={{ height: "28px", fontSize: "0.72rem", padding: "0 0.6rem" }}
                      onClick={() => setExpandedId(isExpanded ? null : req.id)}
                    >
                      {isExpanded ? "Hide Details" : "Inspect / Letter"}
                    </button>
                  </div>

                  {/* Workflow Visualizer Route */}
                  <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "0.35rem" }}>
                    {req.workflow.map((stage, sIdx) => {
                      const done = req.status === "Approved" || sIdx < req.currentStageIndex;
                      const current = !isFinal && sIdx === req.currentStageIndex;
                      return (
                        <React.Fragment key={`${req.id}-${stage}`}>
                          <span
                            className={`cm-pill ${done ? "safe" : current ? "warn" : ""}`}
                            style={{ fontSize: "0.7rem" }}
                          >
                            {done ? "✓ " : current ? "● " : ""}
                            {stage}
                          </span>
                          {sIdx < req.workflow.length - 1 && (
                            <ArrowRight size={11} style={{ color: "var(--text-muted)" }} />
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>

                  <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", margin: 0 }}>
                    {req.description}
                  </p>

                  {/* Expanded Timeline, Formal Letter & Comments */}
                  {isExpanded && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem", paddingTop: "0.45rem", borderTop: "1px solid var(--border)" }}>
                      <div>
                        <strong style={{ fontSize: "0.76rem", color: "var(--text-secondary)" }}>
                          Approval Timeline
                        </strong>
                        <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem", marginTop: "0.35rem" }}>
                          {req.timeline.map((t, idx) => (
                            <div key={idx} style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.76rem" }}>
                              <span style={{ color: t.completed ? "var(--safe)" : "var(--text-muted)", fontWeight: 700 }}>
                                {t.completed ? "✓" : "○"}
                              </span>
                              <span>{t.label}</span>
                              {t.timestamp && (
                                <span className="mono" style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>
                                  ({new Date(t.timestamp).toLocaleString()})
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>

                      <div>
                        <strong style={{ fontSize: "0.76rem", color: "var(--text-secondary)" }}>
                          Formal Institutional Letter
                        </strong>
                        <pre
                          className="mono"
                          style={{
                            marginTop: "0.35rem",
                            padding: "0.65rem",
                            borderRadius: "8px",
                            background: "var(--bg)",
                            border: "1px solid var(--border)",
                            fontSize: "0.73rem",
                            whiteSpace: "pre-wrap",
                            maxHeight: "200px",
                            overflowY: "auto",
                          }}
                        >
                          {req.generatedLetter}
                        </pre>
                      </div>

                      {req.comments.length > 0 && (
                        <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                          <strong style={{ fontSize: "0.76rem", color: "var(--text-secondary)" }}>
                            Review Comments
                          </strong>
                          {req.comments.map((c, cIdx) => (
                            <div key={cIdx} style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                              <strong>{c.author}:</strong> {c.text}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Official Review Action Controls */}
                  {isMyTurn && (
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "0.5rem",
                        paddingTop: "0.5rem",
                        borderTop: "1px solid var(--border)",
                      }}
                    >
                      <input
                        className="cm-input"
                        style={{ height: "36px", fontSize: "0.8rem" }}
                        placeholder="Optional remark for Approve/Forward, required for Changes/Reject…"
                        value={remarkMap[req.id] || ""}
                        onChange={(e) =>
                          setRemarkMap((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                      />
                      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          className="cm-btn cm-btn-teal"
                          style={{ height: "34px", fontSize: "0.75rem" }}
                          onClick={() => handleDecision(req.id, "approve")}
                        >
                          <CheckCircle2 size={14} /> Approve Directly
                        </button>
                        {canForward && (
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            className="cm-btn cm-btn-primary"
                            style={{ height: "34px", fontSize: "0.75rem" }}
                            onClick={() => handleDecision(req.id, "forward")}
                          >
                            <ArrowRight size={14} /> Forward to {nextStageName}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          className="cm-btn"
                          style={{ height: "34px", fontSize: "0.75rem" }}
                          onClick={() => handleDecision(req.id, "changes")}
                        >
                          <RotateCcw size={14} /> Request Changes
                        </button>
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          className="cm-btn cm-btn-danger"
                          style={{ height: "34px", fontSize: "0.75rem" }}
                          onClick={() => handleDecision(req.id, "reject")}
                        >
                          <XCircle size={14} /> Reject
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Student Revision / Resubmit if Changes Requested */}
                  {canSubmitRequest && req.status === "Changes Requested" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem", paddingTop: "0.45rem", borderTop: "1px solid var(--border)" }}>
                      <textarea
                        className="cm-input"
                        style={{ height: "62px", padding: "0.5rem 0.7rem", fontSize: "0.8rem" }}
                        value={reviseMap[req.id] ?? req.description}
                        onChange={(e) =>
                          setReviseMap((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                      />
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        className="cm-btn cm-btn-primary"
                        style={{ height: "34px", fontSize: "0.76rem", alignSelf: "flex-start" }}
                        onClick={() => handleResubmit(req.id, req.description)}
                      >
                        <RotateCcw size={14} /> Revise &amp; Resubmit to Coordinator
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Available Workflows Reference Strip */}
      {workflows.length > 0 && (
        <div className="cm-card-sm">
          <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-muted)", marginBottom: "0.45rem" }}>
            CONFIGURED APPROVAL WORKFLOWS ({profile.collegeId.toUpperCase()})
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            {workflows.map((wf) => (
              <div
                key={wf.id}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "flex-start",
                  gap: "0.25rem",
                  fontSize: "0.76rem",
                }}
              >
                <strong>{wf.name}</strong>
                <span className="cm-pill mono">{wf.steps.join(" -> ")}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
