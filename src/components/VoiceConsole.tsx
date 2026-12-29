"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  Compass,
  Mic,
  MicOff,
  Radio,
  Send,
  ShieldCheck,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { UserProfile } from "@/types/campus";

interface Telemetry {
  sttMs?: number;
  logicMs?: number;
  ttsMs?: number;
  languageLabel?: string;
  usedLlm?: boolean;
}

interface ConversationTurn {
  id: string;
  userText: string;
  detectedLang?: string;
  replyText: string;
  intent: string;
  ttsLanguage: "te-IN" | "en-IN";
  cardData?: Record<string, unknown>;
  telemetry: Telemetry;
  audioUrl?: string;
}

interface VoiceConsoleProps {
  profile: UserProfile;
  atClock: string;
  workspaceMode?: "campus" | "ian";
  onRouteHighlight?: (route: Record<string, unknown>) => void;
  onAttendanceSynced?: () => void;
  onClubsUpdated?: () => void;
  onHierarchyUpdated?: () => void;
}

type VoicePhase = "idle" | "listening" | "recording" | "transcribing" | "thinking" | "speaking";

export default function VoiceConsole({
  profile,
  atClock,
  workspaceMode = "campus",
  onRouteHighlight,
  onAttendanceSynced,
  onClubsUpdated,
  onHierarchyUpdated,
}: VoiceConsoleProps) {
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [vadEnabled, setVadEnabled] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [voiceGender, setVoiceGender] = useState<"female" | "male">("female");
  const [textInput, setTextInput] = useState("");
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [meterLevels, setMeterLevels] = useState<number[]>(Array(7).fill(6));

  const phaseRef = useRef<VoicePhase>("idle");
  const vadEnabledRef = useRef(false);
  const autoSpeakRef = useRef(true);
  const voiceGenderRef = useRef<"female" | "male">("female");
  const atClockRef = useRef(atClock);

  const audioElemRef = useRef<HTMLAudioElement | null>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const cancelCaptureRef = useRef(false);
  const audioUnlockedRef = useRef(false);

  const unlockAudioPlayback = useCallback(() => {
    if (audioUnlockedRef.current || typeof window === "undefined") return;
    audioUnlockedRef.current = true;
    try {
      if (!audioElemRef.current) audioElemRef.current = new Audio();
      const a = audioElemRef.current;
      a.setAttribute("playsinline", "true");
      a.preload = "auto";
      a.src =
        "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
      const p = a.play();
      if (p && typeof p.then === "function") {
        p.then(() => a.pause()).catch(() => {});
      }
    } catch {
      // Ignore unlock failure
    }
  }, []);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    vadEnabledRef.current = vadEnabled;
  }, [vadEnabled]);

  useEffect(() => {
    autoSpeakRef.current = autoSpeak;
  }, [autoSpeak]);

  useEffect(() => {
    voiceGenderRef.current = voiceGender;
  }, [voiceGender]);

  useEffect(() => {
    atClockRef.current = atClock;
  }, [atClock]);

  useEffect(() => {
    if (turns.length > 0) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [turns]);

  useEffect(() => {
    setTurns([]);
    setErrorMsg(null);
  }, [profile.id]);

  const stopAudioPlayback = useCallback(() => {
    if (audioElemRef.current) {
      audioElemRef.current.pause();
      audioElemRef.current.currentTime = 0;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const cleanupCapture = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (activeStreamRef.current) {
      activeStreamRef.current.getTracks().forEach((t) => t.stop());
      activeStreamRef.current = null;
    }
    recorderRef.current = null;
    setMeterLevels(Array(7).fill(6));
  }, []);

  useEffect(() => {
    return () => {
      cancelCaptureRef.current = true;
      cleanupCapture();
      stopAudioPlayback();
    };
  }, [cleanupCapture, stopAudioPlayback]);

  const quickPrompts = useMemo(() => {
    const isOfficial =
      profile.role === "class_coordinator" ||
      profile.role === "deputy_hod" ||
      profile.role === "hod" ||
      profile.role === "admin";

    if (isOfficial) {
      if (workspaceMode === "campus") {
        return [
          "Campus లో ఏం clubs ఉన్నాయి?",
          "Canteen లో biryani ఎంత?",
          "Main Gate నుండి G-03 ఎలా వెళ్ళాలి?",
          "Pending approvals ఏమున్నాయి?",
        ];
      }
      return [
        "Pending approvals ఏమున్నాయి?",
        "Show pending requests",
        profile.role === "hod" || profile.role === "admin"
          ? "Approve latest request"
          : "Forward latest request to next authority",
        "Request changes reason attach budget details",
      ];
    }

    if (workspaceMode === "ian") {
      if (profile.role === "staff") {
        return [
          "Pending approvals ఏమున్నాయి?",
          "Approval status ఏంటి?",
          "Next free period ఎప్పుడు?",
          "Which class do I have next?",
        ];
      }
      if (profile.role === "canteen") {
        return [
          "Biryani ఎంత?",
          "Dosa price comparison",
          "Campus లో ఏం clubs ఉన్నాయి?",
          "Main Gate నుండి Canteen ఎలా వెళ్ళాలి?",
        ];
      }
      if (profile.role === "club_leader") {
        return [
          "Request permission for Friday Coding Workshop in G-03",
          "Request Auditorium permission for 150 students",
          "Approval status ఏంటి?",
          "Tell about my club",
        ];
      }
      return [
        "Request On-Duty leave for AI Hackathon in G-03 tomorrow",
        "Apply medical leave for 2 days",
        "Approval status ఏంటి?",
        "Workshop కి పర్మిషన్ కావాలి",
      ];
    }

    if (profile.role === "club_leader") {
      return [
        "Tell about my club",
        "Update my club: This Friday at 4 PM we are hosting a Voice AI & Hackathon Workshop in G-03!",
        "Request permission for Friday Coding Workshop in G-03",
        "Approval status ఏంటి?",
      ];
    }
    if (profile.role === "staff") {
      return [
        "Next free period ఎప్పుడు?",
        "Which class do I have next?",
        "ఈ రోజు నా schedule ఏమిటి?",
        "Campus లో ఏం clubs ఉన్నాయి?",
        "Canteen లో biryani ఎంత?",
      ];
    }
    if (profile.role === "canteen") {
      return [
        "Biryani ఎంత?",
        "Dosa price comparison",
        "Chai ఎంత?",
        "Campus లో ఏం clubs ఉన్నాయి?",
      ];
    }
    return [
      "నా attendance ఎంత?",
      "నేను రేపు రాకపోతే attendance ఎంత ఉంటుంది?",
      "6th and 7th period skip చేస్తే?",
      "ఈ వారం ఎన్ని periods miss అయ్యాను?",
      "ఇక్కడ ఉన్నాను Library దగ్గర, next class ఎక్కడ?",
      "Request On-Duty leave for AI Hackathon in G-03",
      "Campus లో ఏం clubs ఉన్నాయి?",
      "Biryani ఎంత?",
    ];
  }, [profile.role, workspaceMode]);

  const playTtsAudio = useCallback(
    async (text: string, languageCode: "te-IN" | "en-IN"): Promise<{ audioUrl?: string; ttsMs: number }> => {
      const t0 = performance.now();
      try {
        const res = await fetch("/api/voice/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text,
            languageCode,
            gender: voiceGenderRef.current,
          }),
        });
        const headerMs = Number(res.headers.get("X-TTS-Latency-Ms") || "0");
        if (!res.ok) throw new Error("TTS endpoint returned error");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const ttsMs = headerMs || Math.round(performance.now() - t0);

        if (autoSpeakRef.current) {
          setPhase("speaking");
          await new Promise<void>((resolve) => {
            if (!audioElemRef.current) audioElemRef.current = new Audio();
            const audio = audioElemRef.current;
            audio.setAttribute("playsinline", "true");
            const done = () => {
              audio.removeEventListener("ended", done);
              audio.removeEventListener("error", done);
              resolve();
            };
            audio.addEventListener("ended", done);
            audio.addEventListener("error", done);
            audio.src = url;
            audio.play().catch(() => done());
          });
        }
        return { audioUrl: url, ttsMs };
      } catch {
        // Browser speech fallback
        if (autoSpeakRef.current && "speechSynthesis" in window) {
          setPhase("speaking");
          await new Promise<void>((resolve) => {
            const utter = new SpeechSynthesisUtterance(text);
            utter.lang = languageCode;
            utter.onend = () => resolve();
            utter.onerror = () => resolve();
            window.speechSynthesis.speak(utter);
          });
        }
        return { ttsMs: Math.round(performance.now() - t0) };
      }
    },
    []
  );

  // Ref for recursive VAD loop
  const startCaptureRef = useRef<(mode: "tap" | "vad") => Promise<void>>(async () => {});

  const processQueryAndSpeak = useCallback(
    async (
      transcript: string,
      saarasLanguageCode: string | null,
      sttMs?: number,
      detectedLangLabel?: string
    ) => {
      setPhase("thinking");
      setErrorMsg(null);

      try {
        const res = await fetch("/api/voice/query", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript,
            languageCode: saarasLanguageCode,
            profile,
            atClock: atClockRef.current || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          setErrorMsg(data.error || "Could not answer query.");
          setPhase("idle");
          return;
        }

        // Notify parent map if navigation route exists
        if (data.cardData?.route && onRouteHighlight) {
          onRouteHighlight(data.cardData.route as Record<string, unknown>);
        }
        if (data.intent?.startsWith("attendance_") && onAttendanceSynced) {
          onAttendanceSynced();
        }
        if (data.intent === "club_update" && onClubsUpdated) {
          onClubsUpdated();
        }
        if (
          (data.intent === "hierarchy_submit" ||
            data.intent === "hierarchy_status" ||
            data.intent === "hierarchy_decide") &&
          onHierarchyUpdated
        ) {
          onHierarchyUpdated();
        }

        const { audioUrl, ttsMs } = await playTtsAudio(
          data.replyText,
          data.ttsLanguage || "te-IN"
        );

        setTurns((prev) => [
          ...prev,
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            userText: transcript,
            detectedLang: detectedLangLabel || data.languageLabel,
            replyText: data.replyText,
            intent: data.intent,
            ttsLanguage: data.ttsLanguage || "te-IN",
            cardData: data.cardData,
            audioUrl,
            telemetry: {
              sttMs,
              logicMs: data.logicMs,
              ttsMs,
              languageLabel: data.languageLabel,
              usedLlm: data.usedLlmParser,
            },
          },
        ]);

        if (vadEnabledRef.current) {
          setTimeout(() => {
            if (vadEnabledRef.current) startCaptureRef.current("vad");
          }, 650);
        } else {
          setPhase("idle");
        }
      } catch {
        setErrorMsg("Network error while processing voice query.");
        setPhase("idle");
      }
    },
    [profile, playTtsAudio, onRouteHighlight, onAttendanceSynced, onClubsUpdated, onHierarchyUpdated]
  );

  const handleAudioBlob = useCallback(
    async (blob: Blob, mimeType: string) => {
      setPhase("transcribing");
      setErrorMsg(null);
      try {
        const cleanMime = mimeType.split(";")[0].trim().toLowerCase();
        const ext = cleanMime.includes("mp4")
          ? "mp4"
          : cleanMime.includes("ogg")
            ? "ogg"
            : cleanMime.includes("wav")
              ? "wav"
              : "webm";
        const form = new FormData();
        form.append("file", blob, `query.${ext}`);
        form.append("mimeType", cleanMime || "audio/webm");
        const res = await fetch("/api/voice/stt", { method: "POST", body: form });
        const data = await res.json();

        const cleanTranscript = (data.transcript || "").trim();
        const isNoiseHallucination =
          cleanTranscript.length < 2 ||
          /^(you|thank you|thanks|thanks for watching|\.+|-+)$/i.test(cleanTranscript);

        if (!res.ok || !data.success || isNoiseHallucination) {
          if (vadEnabledRef.current) {
            setTimeout(() => {
              if (vadEnabledRef.current) startCaptureRef.current("vad");
            }, 350);
            return;
          }
          setErrorMsg(data.error || "Could not hear clear speech. Please try again.");
          setPhase("idle");
          return;
        }

        await processQueryAndSpeak(
          cleanTranscript,
          data.languageCode,
          data.sttMs,
          data.detectedLanguage?.label
        );
      } catch {
        setErrorMsg("Speech-to-text request failed.");
        setPhase("idle");
      }
    },
    [processQueryAndSpeak]
  );

  const startCapture = useCallback(
    async (mode: "tap" | "vad") => {
      stopAudioPlayback();
      cleanupCapture();
      cancelCaptureRef.current = false;
      setErrorMsg(null);

      if (!window.isSecureContext && !/^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname)) {
        setErrorMsg(
          "Mobile browsers require HTTPS for microphone access. Open the HTTPS link or use text/quick prompts below."
        );
        setVadEnabled(false);
        setPhase("idle");
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setErrorMsg("Microphone recording is not supported in this browser.");
        setPhase("idle");
        return;
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch {
        setErrorMsg("Microphone permission denied. Please allow mic access or type below.");
        setVadEnabled(false);
        setPhase("idle");
        return;
      }

      activeStreamRef.current = stream;
      const preferredMime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(
        (m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)
      );
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;

      const chunks: BlobPart[] = [];
      let speechDetected = false;
      let speechMs = 0;
      let silenceMs = 0;
      let lastTick = performance.now();
      const captureStartedAt = Date.now();

      setPhase(mode === "vad" ? "listening" : "recording");

      // Web Audio Analyser for meter + auto-submit on silence (both tap & vad modes)
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        if (ctx.state === "suspended") {
          ctx.resume().catch(() => {});
        }
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);

        const timeData = new Uint8Array(analyser.fftSize);
        const freqData = new Uint8Array(analyser.frequencyBinCount);

        const onsetThreshold = mode === "vad" ? 0.045 : 0.018;
        const onsetMsRequired = mode === "vad" ? 240 : 100;
        const silenceThreshold = mode === "vad" ? 0.025 : 0.015;
        const silenceHangoverMs = mode === "vad" ? 1150 : 900;

        const loop = () => {
          if (cancelCaptureRef.current || !recorderRef.current) return;
          const now = performance.now();
          const dt = now - lastTick;
          lastTick = now;

          analyser.getByteFrequencyData(freqData);
          setMeterLevels(
            Array.from({ length: 7 }, (_, i) =>
              Math.max(6, Math.min(24, Math.round(((freqData[i * 2] || 0) / 255) * 24)))
            )
          );

          if (recorder.state === "recording") {
            analyser.getByteTimeDomainData(timeData);
            let sum = 0;
            for (let i = 0; i < timeData.length; i++) {
              const v = (timeData[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / timeData.length);

            if (rms > onsetThreshold) {
              speechMs += dt;
              silenceMs = 0;
              if (speechMs >= onsetMsRequired && !speechDetected) {
                speechDetected = true;
                setPhase("recording");
              }
            } else if (speechDetected && rms <= silenceThreshold) {
              silenceMs += dt;
              if (silenceMs >= silenceHangoverMs) {
                recorder.stop();
                return;
              }
            } else if (speechDetected) {
              // Brief dip above silence threshold keeps recording smoothly
              silenceMs = Math.max(0, silenceMs - dt * 0.5);
            } else if (mode === "vad" && Date.now() - captureStartedAt > 12_000) {
              // Refresh rolling buffer if VAD idle too long without speech
              cancelCaptureRef.current = true;
              recorder.stop();
              cleanupCapture();
              if (vadEnabledRef.current) startCaptureRef.current("vad");
              return;
            } else if (mode === "tap" && Date.now() - captureStartedAt > 6_000) {
              // Auto-stop tap recording if user paused too long before speaking
              recorder.stop();
              return;
            }
          }

          rafRef.current = requestAnimationFrame(loop);
        };
        rafRef.current = requestAnimationFrame(loop);
      } catch {
        // Visualizer optional
      }

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = async () => {
        const mime = recorder.mimeType || preferredMime || "audio/webm";
        const blob = new Blob(chunks, { type: mime });
        cleanupCapture();

        if (cancelCaptureRef.current) return;
        if (mode === "vad" && !speechDetected) {
          if (vadEnabledRef.current) startCaptureRef.current("vad");
          else setPhase("idle");
          return;
        }
        if (blob.size < 250) {
          if (vadEnabledRef.current) startCaptureRef.current("vad");
          else {
            setErrorMsg("Recording was silent or too short.");
            setPhase("idle");
          }
          return;
        }

        await handleAudioBlob(blob, mime);
      };

      recorder.start(250);
      if (mode === "tap") {
        timerRef.current = setTimeout(() => {
          if (recorder.state === "recording") recorder.stop();
        }, 15_000);
      }
    },
    [cleanupCapture, handleAudioBlob, stopAudioPlayback]
  );

  useEffect(() => {
    startCaptureRef.current = startCapture;
  }, [startCapture]);

  function handleMicClick() {
    unlockAudioPlayback();
    if (phase === "recording" || phase === "listening") {
      if (recorderRef.current && recorderRef.current.state === "recording") {
        recorderRef.current.stop();
      } else {
        cancelCaptureRef.current = true;
        cleanupCapture();
        setPhase("idle");
      }
      return;
    }
    if (phase === "speaking") {
      stopAudioPlayback();
      setPhase("idle");
      return;
    }
    if (phase === "idle") {
      startCapture(vadEnabled ? "vad" : "tap");
    }
  }

  function toggleVadMode() {
    unlockAudioPlayback();
    const next = !vadEnabled;
    setVadEnabled(next);
    if (!next) {
      cancelCaptureRef.current = true;
      if (recorderRef.current && recorderRef.current.state === "recording") {
        recorderRef.current.stop();
      }
      cleanupCapture();
      stopAudioPlayback();
      setPhase("idle");
    } else if (phase === "idle") {
      startCapture("vad");
    }
  }

  function replayUrl(url?: string, fallbackText?: string, lang: "te-IN" | "en-IN" = "te-IN") {
    stopAudioPlayback();
    if (url) {
      if (!audioElemRef.current) audioElemRef.current = new Audio();
      const audio = audioElemRef.current;
      audio.onended = () => setPhase("idle");
      audio.onerror = () => setPhase("idle");
      audio.src = url;
      setPhase("speaking");
      audio.play().catch(() => setPhase("idle"));
    } else if (fallbackText) {
      playTtsAudio(fallbackText, lang);
    }
  }

  const orbStateClass =
    phase === "listening" || phase === "recording"
      ? "listening"
      : phase === "speaking"
        ? "speaking"
        : phase === "transcribing" || phase === "thinking"
          ? "thinking"
          : "";

  const phaseLabel: Record<VoicePhase, string> = {
    idle: "Tap Mic & Speak — Auto-Submits When Done",
    listening: "VAD Listening… Start speaking anytime",
    recording: vadEnabled
      ? "Speech detected… auto-sends on pause"
      : "Listening… Auto-submits when you pause (or tap to send)",
    transcribing: "Transcribing with Sarvam Saaras v4…",
    thinking: "Getting your answer…",
    speaking: "Speaking with Sarvam Bulbul v4…",
  };

  return (
    <div className="cm-card" style={{ display: "flex", flexDirection: "column" }}>
      {/* Top Controls Bar */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.5rem",
          flexWrap: "wrap",
          paddingBottom: "0.75rem",
          borderBottom: "1px solid var(--border)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
          <Bot size={18} style={{ color: "var(--accent)" }} />
          <strong style={{ fontSize: "0.95rem" }}>Voice Assistant</strong>
          <span className="cm-pill teal">Auto-Detect Te/En</span>
        </div>

        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className={`cm-btn ${vadEnabled ? "cm-btn-teal" : ""}`}
            style={{ height: "32px", fontSize: "0.74rem" }}
            onClick={toggleVadMode}
            title="Hands-free continuous Voice Activity Detection mode"
          >
            <Radio size={13} />
            {vadEnabled ? "Hands-Free VAD: ON" : "Hands-Free VAD"}
          </button>

          <button
            type="button"
            className="cm-btn"
            style={{ height: "32px", fontSize: "0.74rem" }}
            onClick={() => setVoiceGender((g) => (g === "female" ? "male" : "female"))}
          >
            Voice: {voiceGender === "female" ? "Kavitha" : "Charan"}
          </button>

          <button
            type="button"
            className={`cm-btn ${autoSpeak ? "" : "cm-btn-danger"}`}
            style={{ height: "32px", padding: "0 0.55rem" }}
            onClick={() => {
              const next = !autoSpeak;
              setAutoSpeak(next);
              if (!next) stopAudioPlayback();
            }}
            title={autoSpeak ? "Mute auto-speech" : "Enable auto-speech"}
          >
            {autoSpeak ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
        </div>
      </div>

      {/* Central Mic Orb */}
      <div className="voice-orb-stage">
        <div className={`orb-wrap ${orbStateClass}`}>
          <div className="orb-halo" />
          <button
            type="button"
            aria-label={phaseLabel[phase]}
            className={`orb-btn ${orbStateClass}`}
            disabled={phase === "transcribing" || phase === "thinking"}
            onClick={handleMicClick}
          >
            {phase === "recording" || phase === "listening" ? (
              <MicOff size={32} />
            ) : phase === "speaking" ? (
              <Volume2 size={32} />
            ) : phase === "transcribing" || phase === "thinking" ? (
              <Activity size={32} />
            ) : (
              <Mic size={32} />
            )}
          </button>
        </div>

        <div className="meter-row" aria-hidden="true">
          {meterLevels.map((h, i) => (
            <span key={i} className="meter-bar" style={{ height: `${h}px` }} />
          ))}
        </div>

        <div style={{ fontSize: "0.86rem", fontWeight: 700 }}>{phaseLabel[phase]}</div>
      </div>

      {errorMsg && (
        <div
          style={{
            padding: "0.55rem 0.8rem",
            borderRadius: "10px",
            background: "var(--crit-soft)",
            color: "var(--crit)",
            fontSize: "0.8rem",
            fontWeight: 600,
            marginBottom: "0.65rem",
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* Text Fallback Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          unlockAudioPlayback();
          const q = textInput.trim();
          if (!q || phase === "thinking") return;
          setTextInput("");
          processQueryAndSpeak(q, null);
        }}
        style={{ display: "flex", gap: "0.45rem" }}
      >
        <input
          className="cm-input"
          style={{ height: "42px", fontSize: "0.88rem" }}
          placeholder="Or type in Telugu / Tenglish / English…"
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
        />
        <button
          type="submit"
          className="cm-btn cm-btn-primary"
          style={{ height: "42px", padding: "0 0.9rem" }}
          disabled={phase === "thinking" || !textInput.trim()}
        >
          <Send size={15} />
        </button>
      </form>

      {/* Quick Prompts */}
      <div className="prompt-chips">
        {quickPrompts.map((p) => (
          <button
            key={p}
            type="button"
            className="prompt-chip"
            onClick={() => {
              unlockAudioPlayback();
              processQueryAndSpeak(p, null);
            }}
          >
            {p}
          </button>
        ))}
      </div>

      {/* Conversation History */}
      <div className="chat-thread">
        {turns.length === 0 ? (
          <div
            className="cm-card-sm"
            style={{ fontSize: "0.82rem", color: "var(--text-muted)", textAlign: "center" }}
          >
            Logged in as <strong>{profile.name}</strong> ({profile.role.toUpperCase()} •{" "}
            {profile.id}). Tap the mic or try a quick prompt above!
          </div>
        ) : (
          turns.map((turn) => (
            <React.Fragment key={turn.id}>
              <div className="msg-user">
                <div style={{ fontSize: "0.86rem", fontWeight: 600 }}>{turn.userText}</div>
                {turn.detectedLang && (
                  <div style={{ fontSize: "0.68rem", color: "var(--accent)", marginTop: "0.2rem" }}>
                    Detected: {turn.detectedLang}
                  </div>
                )}
              </div>

              <div className="msg-bot">
                <div style={{ fontSize: "0.88rem", lineHeight: 1.55 }}>{turn.replyText}</div>

                {/* Inline Structured Card Highlights */}
                {turn.cardData?.type === "canteen_price" &&
                  Boolean((turn.cardData as { comparison?: { matches?: unknown[] } }).comparison?.matches?.length) && (
                    <div
                      style={{
                        display: "flex",
                        gap: "0.45rem",
                        flexWrap: "wrap",
                        marginTop: "0.6rem",
                      }}
                    >
                      {(
                        (turn.cardData as {
                          comparison: {
                            cheapestItem?: { id: string };
                            matches: Array<{
                              id: string;
                              canteenName: string;
                              itemName: string;
                              price: number;
                            }>;
                          };
                        }).comparison.matches || []
                      ).map((m) => {
                        const isCheapest =
                          m.id ===
                          (turn.cardData as { comparison: { cheapestItem?: { id: string } } })
                            .comparison.cheapestItem?.id;
                        return (
                          <span
                            key={m.id}
                            className={`cm-pill ${isCheapest ? "safe" : "warn"} mono`}
                          >
                            {m.canteenName}: {m.itemName} ₹{m.price}
                            {isCheapest ? " ★ Cheapest" : ""}
                          </span>
                        );
                      })}
                    </div>
                  )}

                {(turn.cardData?.type === "navigation" ||
                  turn.cardData?.type === "navigate_next_class" ||
                  (turn.cardData?.type === "club_info" &&
                    Boolean((turn.cardData as { route?: { found?: boolean } }).route?.found))) &&
                  Boolean((turn.cardData as { route?: { found?: boolean } }).route?.found) && (
                    <div
                      style={{
                        marginTop: "0.55rem",
                        display: "flex",
                        alignItems: "center",
                        gap: "0.45rem",
                        flexWrap: "wrap",
                      }}
                    >
                      <span className="cm-pill teal">
                        <Compass size={12} /> Map Route Highlighted
                      </span>
                    </div>
                  )}

                {(turn.cardData?.type === "club_list" ||
                  turn.cardData?.type === "club_info" ||
                  turn.cardData?.type === "club_update") && (
                  <div
                    style={{
                      marginTop: "0.55rem",
                      display: "flex",
                      alignItems: "center",
                      gap: "0.4rem",
                      flexWrap: "wrap",
                    }}
                  >
                    <span className="cm-pill teal">
                      <Users size={12} />{" "}
                      {turn.cardData?.type === "club_list"
                        ? `${((turn.cardData as { clubs?: unknown[] }).clubs || []).length} Active Campus Clubs`
                        : ((turn.cardData as { club?: { name?: string } }).club?.name || "Campus Club")}
                    </span>
                    {onClubsUpdated && turn.cardData?.type === "club_update" && (
                      <button
                        type="button"
                        className="cm-btn"
                        style={{ height: "26px", fontSize: "0.7rem", padding: "0 0.55rem" }}
                        onClick={onClubsUpdated}
                      >
                        View Club Studio
                      </button>
                    )}
                  </div>
                )}

                {(turn.cardData?.type === "hierarchy_submit" ||
                  turn.cardData?.type === "hierarchy_decide" ||
                  turn.cardData?.type === "hierarchy_status") && (
                  <div
                    style={{
                      marginTop: "0.55rem",
                      display: "flex",
                      alignItems: "center",
                      gap: "0.4rem",
                      flexWrap: "wrap",
                    }}
                  >
                    <span className="cm-pill warn">
                      <ShieldCheck size={12} />{" "}
                      {turn.cardData?.type === "hierarchy_status"
                        ? "IAN Hierarchy Queue Synced"
                        : `${((turn.cardData as { request?: { id?: string; status?: string } }).request?.id || "Request")} • ${((turn.cardData as { request?: { status?: string } }).request?.status || "Updated")}`}
                    </span>
                    {onHierarchyUpdated && (
                      <button
                        type="button"
                        className="cm-btn"
                        style={{ height: "26px", fontSize: "0.7rem", padding: "0 0.55rem" }}
                        onClick={onHierarchyUpdated}
                      >
                        Open IAN Mode
                      </button>
                    )}
                  </div>
                )}

                {Boolean(
                  (turn.cardData as { summary?: { lowSubjects?: Array<{ name: string; percentage: number }> } })
                    ?.summary?.lowSubjects?.length ||
                    (turn.cardData as { simulation?: { lowSubjects?: Array<{ name: string; percentage: number }> } })
                      ?.simulation?.lowSubjects?.length
                ) && (
                  <div
                    style={{
                      marginTop: "0.55rem",
                      display: "flex",
                      alignItems: "center",
                      gap: "0.35rem",
                      fontSize: "0.75rem",
                      color: "var(--crit)",
                      fontWeight: 700,
                    }}
                  >
                    <AlertTriangle size={13} /> Proactive &lt;75% Warning Included
                  </div>
                )}

                {/* Audio Replay & Latency Telemetry */}
                <div
                  style={{
                    marginTop: "0.65rem",
                    paddingTop: "0.5rem",
                    borderTop: "1px solid var(--border)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "0.45rem",
                  }}
                >
                  <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                    {typeof turn.telemetry.sttMs === "number" && (
                      <span className="cm-pill mono">STT {turn.telemetry.sttMs}ms</span>
                    )}
                    {typeof turn.telemetry.logicMs === "number" && (
                      <span className="cm-pill mono">
                        Logic {turn.telemetry.logicMs}ms{turn.telemetry.usedLlm ? " (LLM)" : ""}
                      </span>
                    )}
                    {typeof turn.telemetry.ttsMs === "number" && (
                      <span className="cm-pill mono">TTS {turn.telemetry.ttsMs}ms</span>
                    )}
                  </div>

                  <button
                    type="button"
                    className="cm-btn"
                    style={{ height: "28px", fontSize: "0.72rem", padding: "0 0.6rem" }}
                    onClick={() => replayUrl(turn.audioUrl, turn.replyText, turn.ttsLanguage)}
                  >
                    <Volume2 size={12} /> Replay
                  </button>
                </div>
              </div>
            </React.Fragment>
          ))
        )}
        <div ref={chatEndRef} />
      </div>
    </div>
  );
}
