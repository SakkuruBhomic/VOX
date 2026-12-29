"use client";

import React, { useRef, useState } from "react";
import { Building2, GraduationCap, Mic, MicOff, Sparkles, UserCheck } from "lucide-react";
import { normalizeRollNumber } from "@/services/voice/rollNormalizer";
import type { AttendanceRecord, UserProfile } from "@/types/campus";

export interface CollegeSummary {
  id: string;
  name: string;
  shortName: string;
  location: string;
  rollExample: string;
  rollFormatRegex: string;
  demoCredentials: {
    studentRoll: string;
    staffId: string;
    staffPassword: string;
    canteenAccounts: Array<{ id: string; password: string; label: string }>;
    clubAccounts?: Array<{ id: string; password: string; label: string }>;
    hierarchyAccounts?: Array<{ id: string; password: string; label: string; role: string }>;
  };
}

interface LandingAuthProps {
  colleges: CollegeSummary[];
  selectedCollegeId: string;
  onSelectCollege: (id: string) => void;
  onAuthenticated: (profile: UserProfile, attendance?: AttendanceRecord | null) => void;
}

export default function LandingAuth({
  colleges,
  selectedCollegeId,
  onSelectCollege,
  onAuthenticated,
}: LandingAuthProps) {
  const [loginType, setLoginType] = useState<"student" | "staff">("student");
  const [rollNo, setRollNo] = useState("");
  const [staffId, setStaffId] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recordingRoll, setRecordingRoll] = useState(false);
  const [voiceHint, setVoiceHint] = useState<string | null>(null);

  const mediaRef = useRef<{
    recorder: MediaRecorder;
    stream: MediaStream;
    chunks: BlobPart[];
  } | null>(null);

  const activeCollege =
    colleges.find((c) => c.id === selectedCollegeId) || colleges[0];

  async function submitStudent(targetRoll: string) {
    setError(null);
    const cleaned = targetRoll.trim().toUpperCase();
    if (!cleaned) {
      setError("Please enter your roll number.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          loginType: "student",
          collegeId: selectedCollegeId,
          rollNo: cleaned,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || "Could not sign in with that roll number.");
        setLoading(false);
        return;
      }
      onAuthenticated(data.profile, data.attendance || null);
    } catch {
      setError("Network error while reaching the college portal.");
      setLoading(false);
    }
  }

  async function submitStaff(targetId: string, targetPwd: string) {
    setError(null);
    if (!targetId.trim() || !targetPwd) {
      setError("Please enter both Staff ID and password.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          loginType: "staff",
          collegeId: selectedCollegeId,
          staffId: targetId.trim(),
          password: targetPwd,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || "Invalid staff credentials.");
        setLoading(false);
        return;
      }
      onAuthenticated(data.profile, null);
    } catch {
      setError("Network error while signing in.");
      setLoading(false);
    }
  }

  async function toggleSpeakRoll() {
    if (recordingRoll && mediaRef.current) {
      mediaRef.current.recorder.stop();
      return;
    }

    setError(null);
    setVoiceHint(null);
    if (!window.isSecureContext && !/^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname)) {
      setError("Microphone requires HTTPS on mobile. Open the HTTPS link or type your roll number.");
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
      mediaRef.current = { recorder, stream, chunks };
      setRecordingRoll(true);
      setVoiceHint("Speak your roll number clearly — auto-submits when done…");

      let rollAudioCtx: AudioContext | null = null;
      let rollRaf: number | null = null;
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        rollAudioCtx = new AudioCtx();
        if (rollAudioCtx.state === "suspended") rollAudioCtx.resume().catch(() => {});
        const src = rollAudioCtx.createMediaStreamSource(stream);
        const analyser = rollAudioCtx.createAnalyser();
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
            if (speechMs >= 100) heard = true;
          } else if (heard && rms <= 0.015) {
            silenceMs += dt;
            if (silenceMs >= 950) {
              recorder.stop();
              return;
            }
          }
          rollRaf = requestAnimationFrame(loop);
        };
        rollRaf = requestAnimationFrame(loop);
      } catch {
        // Ignore visualizer failure
      }

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = async () => {
        if (rollRaf) cancelAnimationFrame(rollRaf);
        if (rollAudioCtx) rollAudioCtx.close().catch(() => {});
        stream.getTracks().forEach((t) => t.stop());
        setRecordingRoll(false);
        const recMime = recorder.mimeType || preferredMime || "audio/webm";
        const cleanMime = recMime.split(";")[0].trim().toLowerCase();
        const ext = cleanMime.includes("mp4") ? "mp4" : cleanMime.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(chunks, { type: recMime });
        const form = new FormData();
        form.append("file", blob, `roll.${ext}`);
        form.append("mimeType", cleanMime);
        setVoiceHint("Transcribing roll number with Saaras STT…");
        try {
          const res = await fetch("/api/voice/stt", { method: "POST", body: form });
          const data = await res.json();
          if (data.success && data.transcript) {
            const norm = normalizeRollNumber(data.transcript);
            const candidate = norm.rollNumber || norm.candidates[0] || "";
            if (candidate) {
              setRollNo(candidate);
              if (norm.confidence === "high" && norm.rollNumber) {
                setVoiceHint(`Heard "${data.transcript}" → ${norm.rollNumber}. Signing in…`);
                await submitStudent(norm.rollNumber);
              } else {
                setVoiceHint(`Heard "${data.transcript}" → ${candidate}. Tap Enter VOX to verify.`);
              }
            } else {
              setVoiceHint(`Heard "${data.transcript}". Please verify or type roll number.`);
            }
          } else {
            setVoiceHint(data.error || "Could not hear roll number.");
          }
        } catch {
          setVoiceHint("Voice transcription failed. Please type your roll number.");
        }
      };

      recorder.start();
      setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, 6500);
    } catch {
      setError("Microphone access denied or unavailable.");
      setRecordingRoll(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-hero">
        <div style={{ display: "flex", justifyContent: "center", marginBottom: "0.45rem" }}>
          <svg
            viewBox="0 0 140 120"
            width="104"
            height="88"
            aria-hidden="true"
            style={{ filter: "drop-shadow(3px 3px 0 rgba(107,79,160,0.35))" }}
          >
            {/* Friendly Riso Campus Mascot inspired by vintage screen-print poster */}
            <path
              d="M36 108V54c0-19 15-34 34-34s34 15 34 34v54H36Z"
              fill="#fcfaf3"
              stroke="#6b4fa0"
              strokeWidth="4.5"
              strokeLinejoin="round"
            />
            <polygon
              points="34,26 70,12 106,26 70,38"
              fill="#6b4fa0"
              stroke="#453075"
              strokeWidth="3.5"
              strokeLinejoin="round"
            />
            <path d="M101 28v13" stroke="#6b4fa0" strokeWidth="3.5" strokeLinecap="round" />
            <circle cx="56" cy="57" r="5" fill="#fcfaf3" stroke="#6b4fa0" strokeWidth="3" />
            <circle cx="56" cy="57" r="1.8" fill="#6b4fa0" />
            <circle cx="84" cy="57" r="5" fill="#fcfaf3" stroke="#6b4fa0" strokeWidth="3" />
            <circle cx="84" cy="57" r="1.8" fill="#6b4fa0" />
            <path d="M60 72c5 4 15 4 20 0" fill="none" stroke="#6b4fa0" strokeWidth="3.5" strokeLinecap="round" />
            <path
              d="M40 82h60v26H40Z"
              fill="#6b4fa0"
            />
            <text
              x="70"
              y="99"
              textAnchor="middle"
              fill="#fcfaf3"
              fontSize="13"
              fontWeight="800"
              fontFamily="var(--font-display), sans-serif"
              letterSpacing="0.14em"
            >
              VOX
            </text>
          </svg>
        </div>
        <span className="cm-pill teal">
          <Sparkles size={13} />
          Telugu • Tenglish • English Voice AI (Sarvam Saaras + Bulbul)
        </span>
        <h1>
          Meet <span>VOX</span>
        </h1>
        <p>
          Ask attendance, simulate skips, navigate campus, explore clubs, or run IAN approvals — in Telugu, Tenglish, or English.
        </p>
      </div>

      {/* Multi-College Config Switcher */}
      <div
        className="cm-card-sm"
        style={{
          marginBottom: "1rem",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Building2 size={16} style={{ color: "var(--accent)" }} />
          <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-secondary)" }}>
            Campus Config:
          </span>
        </div>
        <select
          aria-label="Select College Configuration"
          className="cm-select"
          style={{ width: "auto", minWidth: "210px", height: "36px", fontSize: "0.82rem" }}
          value={selectedCollegeId}
          onChange={(e) => {
            setError(null);
            onSelectCollege(e.target.value);
          }}
        >
          {colleges.map((c) => (
            <option key={c.id} value={c.id}>
              {c.shortName} — {c.location}
            </option>
          ))}
        </select>
      </div>

      <div className="cm-card">
        <div className="role-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={loginType === "student"}
            className={`role-tab ${loginType === "student" ? "active" : ""}`}
            onClick={() => {
              setLoginType("student");
              setError(null);
            }}
          >
            <GraduationCap size={16} />
            Student Login
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={loginType === "staff"}
            className={`role-tab ${loginType === "staff" ? "active" : ""}`}
            onClick={() => {
              setLoginType("staff");
              setError(null);
            }}
          >
            <UserCheck size={16} />
            Staff / IAN / Club / Canteen
          </button>
        </div>

        {loginType === "student" ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitStudent(rollNo);
            }}
          >
            <label
              htmlFor="rollInput"
              style={{
                display: "block",
                fontSize: "0.82rem",
                fontWeight: 700,
                color: "var(--text-secondary)",
                marginBottom: "0.45rem",
              }}
            >
              Student Roll Number (No password required)
            </label>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <input
                id="rollInput"
                className="cm-input mono"
                style={{ textTransform: "uppercase", letterSpacing: "0.06em" }}
                placeholder={`e.g. ${activeCollege?.rollExample || "26L31A05DJ"}`}
                value={rollNo}
                onChange={(e) => setRollNo(e.target.value.toUpperCase())}
                autoComplete="off"
              />
              <button
                type="button"
                className={`cm-btn ${recordingRoll ? "cm-btn-danger" : ""}`}
                style={{ height: "44px", padding: "0 0.75rem" }}
                onClick={toggleSpeakRoll}
                title="Speak roll number"
              >
                {recordingRoll ? <MicOff size={17} /> : <Mic size={17} />}
              </button>
            </div>
            {voiceHint && (
              <p style={{ fontSize: "0.76rem", color: "var(--teal)", marginTop: "0.4rem" }}>
                {voiceHint}
              </p>
            )}
            <button
              type="submit"
              disabled={loading}
              className="cm-btn cm-btn-primary"
              style={{ width: "100%", height: "46px", marginTop: "0.95rem", fontSize: "0.92rem" }}
            >
              {loading ? "Syncing Portal Session…" : "Enter VOX"}
            </button>
          </form>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitStaff(staffId, password);
            }}
          >
            <div style={{ marginBottom: "0.85rem" }}>
              <label
                htmlFor="staffIdInput"
                style={{
                  display: "block",
                  fontSize: "0.82rem",
                  fontWeight: 700,
                  color: "var(--text-secondary)",
                  marginBottom: "0.4rem",
                }}
              >
                Staff / IAN Official / Club / Canteen ID
              </label>
              <input
                id="staffIdInput"
                className="cm-input mono"
                style={{ textTransform: "uppercase" }}
                placeholder={`e.g. ${activeCollege?.demoCredentials?.staffId || "FAC101"}`}
                value={staffId}
                onChange={(e) => setStaffId(e.target.value.toUpperCase())}
              />
            </div>
            <div style={{ marginBottom: "1rem" }}>
              <label
                htmlFor="staffPwdInput"
                style={{
                  display: "block",
                  fontSize: "0.82rem",
                  fontWeight: 700,
                  color: "var(--text-secondary)",
                  marginBottom: "0.4rem",
                }}
              >
                Password
              </label>
              <input
                id="staffPwdInput"
                type="password"
                className="cm-input"
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="cm-btn cm-btn-primary"
              style={{ width: "100%", height: "46px", fontSize: "0.92rem" }}
            >
              {loading ? "Signing In…" : "Sign In as Staff"}
            </button>
          </form>
        )}

        {error && (
          <div
            role="alert"
            style={{
              marginTop: "0.9rem",
              padding: "0.65rem 0.85rem",
              borderRadius: "10px",
              background: "var(--crit-soft)",
              border: "1.5px solid var(--crit)",
              color: "var(--crit)",
              fontSize: "0.82rem",
              fontWeight: 600,
            }}
          >
            {error}
          </div>
        )}

        {/* Quick Demo Launcher for Hackathon Testing */}
        {activeCollege?.demoCredentials && (
          <div
            style={{
              marginTop: "1.15rem",
              paddingTop: "0.95rem",
              borderTop: "1px solid var(--border)",
            }}
          >
            <div
              style={{
                fontSize: "0.72rem",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                color: "var(--text-muted)",
                marginBottom: "0.55rem",
              }}
            >
              Quick Demo Access ({activeCollege.shortName})
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
              <button
                type="button"
                className="cm-btn"
                style={{ height: "32px", fontSize: "0.74rem" }}
                disabled={loading}
                onClick={() => {
                  setLoginType("student");
                  setRollNo(activeCollege.demoCredentials.studentRoll);
                  submitStudent(activeCollege.demoCredentials.studentRoll);
                }}
              >
                Student ({activeCollege.demoCredentials.studentRoll})
              </button>
              <button
                type="button"
                className="cm-btn"
                style={{ height: "32px", fontSize: "0.74rem" }}
                disabled={loading}
                onClick={() => {
                  setLoginType("staff");
                  setStaffId(activeCollege.demoCredentials.staffId);
                  setPassword(activeCollege.demoCredentials.staffPassword);
                  submitStaff(
                    activeCollege.demoCredentials.staffId,
                    activeCollege.demoCredentials.staffPassword
                  );
                }}
              >
                Staff ({activeCollege.demoCredentials.staffId})
              </button>
              {activeCollege.demoCredentials.canteenAccounts.map((ca) => (
                <button
                  key={ca.id}
                  type="button"
                  className="cm-btn cm-btn-teal"
                  style={{ height: "32px", fontSize: "0.74rem" }}
                  disabled={loading}
                  onClick={() => {
                    setLoginType("staff");
                    setStaffId(ca.id);
                    setPassword(ca.password);
                    submitStaff(ca.id, ca.password);
                  }}
                >
                  {ca.label}
                </button>
              ))}
              {(activeCollege.demoCredentials.clubAccounts || []).map((cl) => (
                <button
                  key={cl.id}
                  type="button"
                  className="cm-btn cm-btn-teal"
                  style={{ height: "32px", fontSize: "0.74rem" }}
                  disabled={loading}
                  onClick={() => {
                    setLoginType("staff");
                    setStaffId(cl.id);
                    setPassword(cl.password);
                    submitStaff(cl.id, cl.password);
                  }}
                >
                  {cl.label}
                </button>
              ))}
              {(activeCollege.demoCredentials.hierarchyAccounts || []).map((ha) => (
                <button
                  key={ha.id}
                  type="button"
                  className="cm-btn"
                  style={{
                    height: "32px",
                    fontSize: "0.74rem",
                    borderColor: "var(--warn)",
                  }}
                  disabled={loading}
                  onClick={() => {
                    setLoginType("staff");
                    setStaffId(ha.id);
                    setPassword(ha.password);
                    submitStaff(ha.id, ha.password);
                  }}
                >
                  {ha.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
