"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Calendar, Compass, Mic, MicOff, Sparkles, Users, Volume2 } from "lucide-react";
import type { CampusClub, UserProfile } from "@/types/campus";

interface ClubsPanelProps {
  profile: UserProfile;
  onNavigateRoom?: (nodeId: string) => void;
}

export default function ClubsPanel({ profile, onNavigateRoom }: ClubsPanelProps) {
  const [clubs, setClubs] = useState<CampusClub[]>([]);
  const [loading, setLoading] = useState(true);
  const [lang, setLang] = useState<"te" | "en">("te");
  const [recording, setRecording] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  // Leader editable state
  const [pitchEn, setPitchEn] = useState("");
  const [pitchTe, setPitchTe] = useState("");
  const [meetingDay, setMeetingDay] = useState("");
  const [meetingTime, setMeetingTime] = useState("");
  const [room, setRoom] = useState("");
  const [joinOpen, setJoinOpen] = useState(true);
  const [saving, setSaving] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const captureRef = useRef<{
    recorder: MediaRecorder;
    stream: MediaStream;
    chunks: BlobPart[];
  } | null>(null);

  const loadClubs = useCallback(async () => {
    try {
      const res = await fetch(`/api/clubs?collegeId=${encodeURIComponent(profile.collegeId)}`);
      const data = await res.json();
      const loaded: CampusClub[] = data.clubs || [];
      setClubs(loaded);
      if (profile.role === "club_leader" && profile.clubId) {
        const mine = loaded.find((c) => c.id === profile.clubId);
        if (mine) {
          setPitchEn(mine.pitchEn);
          setPitchTe(mine.pitchTe);
          setMeetingDay(mine.meetingDay);
          setMeetingTime(mine.meetingTime);
          setRoom(mine.room);
          setJoinOpen(mine.joinOpen);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [profile.collegeId, profile.clubId, profile.role]);

  useEffect(() => {
    loadClubs();
  }, [loadClubs]);

  const speakClub = useCallback(async (clubId: string, text: string, ttsLang: "te-IN" | "en-IN") => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setPlayingId(clubId);
    try {
      const res = await fetch("/api/voice/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, languageCode: ttsLang, gender: "female" }),
      });
      if (!res.ok) throw new Error("TTS failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      if (!audioRef.current) audioRef.current = new Audio();
      const a = audioRef.current;
      a.setAttribute("playsinline", "true");
      await new Promise<void>((resolve) => {
        const done = () => {
          a.removeEventListener("ended", done);
          a.removeEventListener("error", done);
          resolve();
        };
        a.addEventListener("ended", done);
        a.addEventListener("error", done);
        a.src = url;
        a.play().catch(() => done());
      });
    } catch {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = ttsLang;
        window.speechSynthesis.speak(u);
      }
    } finally {
      setPlayingId(null);
    }
  }, []);

  async function saveLeaderForm(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setSaving(true);
    setVoiceStatus(null);
    try {
      const res = await fetch("/api/clubs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pitchEn,
          pitchTe,
          meetingDay,
          meetingTime,
          room,
          joinOpen,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setVoiceStatus(data.error || "Could not update club.");
      } else {
        setVoiceStatus("Club details saved! Students asking by voice now hear this.");
        await loadClubs();
      }
    } finally {
      setSaving(false);
    }
  }

  async function toggleLeaderVoiceRecord() {
    if (recording && captureRef.current) {
      captureRef.current.recorder.stop();
      return;
    }

    setVoiceStatus(null);
    if (!window.isSecureContext && !/^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname)) {
      setVoiceStatus("Microphone requires HTTPS on mobile. Open the HTTPS link or type below.");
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
      captureRef.current = { recorder, stream, chunks };
      setRecording(true);
      setVoiceStatus("Listening… tell students about your club in Telugu, Tenglish, or English.");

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
            if (silenceMs >= 1100) {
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
        const blob = new Blob(chunks, { type: recMime });
        if (blob.size < 400) {
          setVoiceStatus("Recording too short — tap the mic and speak about your club.");
          return;
        }

        const form = new FormData();
        form.append("file", blob, `club-pitch.${ext}`);
        form.append("mimeType", cleanMime);
        setVoiceStatus("Transcribing with Sarvam Saaras v4…");

        try {
          const sttRes = await fetch("/api/voice/stt", { method: "POST", body: form });
          const sttData = await sttRes.json();
          if (!sttRes.ok || !sttData.success || !sttData.transcript) {
            setVoiceStatus(sttData.error || "Could not transcribe voice note.");
            return;
          }

          setVoiceStatus(`Heard: "${sttData.transcript}". Publishing to students…`);
          const saveRes = await fetch("/api/clubs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              spokenPitch: sttData.transcript,
              saarasLanguageCode: sttData.languageCode,
              fromVoice: true,
            }),
          });
          const saveData = await saveRes.json();
          if (!saveRes.ok) {
            setVoiceStatus(saveData.error || "Could not save voice announcement.");
            return;
          }

          await loadClubs();
          const savedClub: CampusClub | undefined = saveData.club;
          const previewText = savedClub
            ? sttData.languageCode === "en-IN"
              ? savedClub.pitchEn
              : savedClub.pitchTe
            : sttData.transcript;
          setVoiceStatus("Club voice announcement published! Playing preview…");
          await speakClub(
            profile.clubId || "leader-preview",
            previewText,
            sttData.languageCode === "en-IN" ? "en-IN" : "te-IN"
          );
          setVoiceStatus("Club announcement live! Any student asking about clubs will hear this.");
        } catch {
          setVoiceStatus("Voice upload failed — please try again.");
        }
      };

      recorder.start();
      setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, 15_000);
    } catch {
      setVoiceStatus("Microphone permission denied or unavailable.");
      setRecording(false);
    }
  }

  const isClubLeader = profile.role === "club_leader" && Boolean(profile.clubId);
  const myClub = isClubLeader ? clubs.find((c) => c.id === profile.clubId) || null : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      {/* Club Leader Voice Studio */}
      {isClubLeader && myClub && (
        <div
          className="cm-card-sm"
          style={{
            borderColor: "var(--teal)",
            background: "var(--teal-soft)",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "0.75rem",
              flexWrap: "wrap",
              marginBottom: "0.75rem",
            }}
          >
            <div>
              <span className="cm-pill teal" style={{ marginBottom: "0.35rem" }}>
                <Sparkles size={12} /> Club Leader Voice Studio
              </span>
              <h3 style={{ fontSize: "1rem", fontWeight: 800, margin: 0 }}>{myClub.name}</h3>
            </div>

            <button
              type="button"
              className={`cm-btn ${recording ? "cm-btn-danger" : "cm-btn-primary"}`}
              style={{ height: "42px", padding: "0 1rem" }}
              onClick={toggleLeaderVoiceRecord}
            >
              {recording ? <MicOff size={16} /> : <Mic size={16} />}
              {recording ? "Stop Recording" : "Speak About Your Club"}
            </button>
          </div>

          {voiceStatus && (
            <p style={{ fontSize: "0.8rem", color: "var(--teal)", fontWeight: 600, marginBottom: "0.65rem" }}>
              {voiceStatus}
            </p>
          )}

          <form onSubmit={saveLeaderForm} style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
            <div>
              <label style={{ display: "block", fontSize: "0.74rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: "0.25rem" }}>
                Telugu / Tenglish Announcement (for Telugu voice queries)
              </label>
              <textarea
                className="cm-input"
                style={{ height: "64px", padding: "0.55rem 0.75rem", fontSize: "0.82rem", resize: "vertical" }}
                value={pitchTe}
                onChange={(e) => setPitchTe(e.target.value)}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: "0.74rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: "0.25rem" }}>
                English Announcement (for English voice queries)
              </label>
              <textarea
                className="cm-input"
                style={{ height: "64px", padding: "0.55rem 0.75rem", fontSize: "0.82rem", resize: "vertical" }}
                value={pitchEn}
                onChange={(e) => setPitchEn(e.target.value)}
              />
            </div>

            <div className="cm-canteen-form-grid">
              <input
                className="cm-input"
                style={{ height: "38px", fontSize: "0.82rem" }}
                placeholder="Day (e.g. Wed & Fri)"
                value={meetingDay}
                onChange={(e) => setMeetingDay(e.target.value)}
              />
              <input
                className="cm-input mono"
                style={{ height: "38px", fontSize: "0.82rem" }}
                placeholder="Time (e.g. 16:00)"
                value={meetingTime}
                onChange={(e) => setMeetingTime(e.target.value)}
              />
              <input
                className="cm-input mono"
                style={{ height: "38px", fontSize: "0.82rem" }}
                placeholder="Room (e.g. G-03)"
                value={room}
                onChange={(e) => setRoom(e.target.value)}
              />
              <button
                type="submit"
                disabled={saving}
                className="cm-btn cm-btn-teal"
                style={{ height: "38px" }}
              >
                {saving ? "Saving…" : "Save Updates"}
              </button>
            </div>

            <label style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", fontSize: "0.78rem", color: "var(--text-secondary)", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={joinOpen}
                onChange={(e) => setJoinOpen(e.target.checked)}
              />
              Open for student registrations
            </label>
          </form>
        </div>
      )}

      {/* Header + Language Toggle */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.5rem",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
          <Users size={17} style={{ color: "var(--accent)" }} />
          <strong style={{ fontSize: "0.94rem" }}>Campus Clubs Directory ({clubs.length})</strong>
        </div>

        <div style={{ display: "flex", gap: "0.35rem" }}>
          <button
            type="button"
            className={`cm-btn ${lang === "te" ? "cm-btn-primary" : ""}`}
            style={{ height: "30px", fontSize: "0.72rem" }}
            onClick={() => setLang("te")}
          >
            తెలుగు
          </button>
          <button
            type="button"
            className={`cm-btn ${lang === "en" ? "cm-btn-primary" : ""}`}
            style={{ height: "30px", fontSize: "0.72rem" }}
            onClick={() => setLang("en")}
          >
            English
          </button>
        </div>
      </div>

      {/* Club Cards */}
      {loading ? (
        <div className="cm-card-sm" style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
          Loading campus clubs…
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          {clubs.map((club) => {
            const spokenCopy =
              lang === "en"
                ? `${club.name}, led by ${club.leaderName}, meets ${club.meetingDay} at ${club.meetingTime} in Room ${club.room}. ${club.pitchEn}`
                : `${club.name} (Lead: ${club.leaderName}), ${club.meetingDay} ${club.meetingTime} కి Room ${club.room} లో కలుస్తుంది. ${club.pitchTe}`;
            const isMine = profile.clubId === club.id;

            return (
              <div
                key={club.id}
                className="cm-card-sm"
                style={isMine ? { borderColor: "var(--teal)" } : undefined}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: "0.5rem",
                    flexWrap: "wrap",
                    marginBottom: "0.45rem",
                  }}
                >
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                      <strong style={{ fontSize: "0.95rem" }}>{club.name}</strong>
                      <span className="cm-pill">{club.category}</span>
                      {club.joinOpen && <span className="cm-pill safe">Joining Open</span>}
                      {club.voiceNoteUpdatedAt && (
                        <span className="cm-pill teal">Voice Updated</span>
                      )}
                    </div>
                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                      Lead: <strong>{club.leaderName}</strong>
                      {club.facultyAdvisor ? ` • Advisor: ${club.facultyAdvisor}` : ""}
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: "0.35rem" }}>
                    <button
                      type="button"
                      className="cm-btn"
                      style={{ height: "30px", fontSize: "0.74rem", padding: "0 0.6rem" }}
                      disabled={playingId === club.id}
                      onClick={() =>
                        speakClub(club.id, spokenCopy, lang === "en" ? "en-IN" : "te-IN")
                      }
                    >
                      <Volume2 size={13} /> {playingId === club.id ? "Speaking…" : "Listen"}
                    </button>
                    {club.nodeId && onNavigateRoom && (
                      <button
                        type="button"
                        className="cm-btn cm-btn-teal"
                        style={{ height: "30px", fontSize: "0.74rem", padding: "0 0.6rem" }}
                        onClick={() => onNavigateRoom(club.nodeId!)}
                      >
                        <Compass size={13} /> Room {club.room}
                      </button>
                    )}
                  </div>
                </div>

                <p style={{ fontSize: "0.84rem", color: "var(--text-secondary)", lineHeight: 1.5, margin: "0.35rem 0" }}>
                  {lang === "en" ? club.pitchEn : club.pitchTe}
                </p>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.45rem",
                    flexWrap: "wrap",
                    marginTop: "0.45rem",
                    fontSize: "0.74rem",
                    color: "var(--text-muted)",
                  }}
                >
                  <span className="cm-pill mono">
                    <Calendar size={11} /> {club.meetingDay} • {club.meetingTime} • Room {club.room}
                  </span>
                  {(club.highlights || []).map((h) => (
                    <span key={h} className="cm-pill">
                      {h}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
