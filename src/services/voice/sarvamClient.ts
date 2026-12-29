import type { SupportedLanguage } from "@/types/campus";
import { formatNumbersInEnglishForTeluguSpeech } from "./spokenTextFormatter";

const SARVAM_BASE_URL = "https://api.sarvam.ai";

export function getSarvamApiKey(): string {
  const key = (process.env.SARVAM_API_KEY || "").trim();
  if (!key) {
    throw new Error("SARVAM_API_KEY is missing in environment configuration.");
  }
  return key;
}

export interface SttResult {
  transcript: string;
  languageCode: string | null;
  languageProbability: number | null;
  modelUsed: string;
  latencyMs: number;
}

export async function transcribeAudio({
  audioBuffer,
  mimeType = "audio/webm",
  keyterms = [],
}: {
  audioBuffer: Buffer;
  mimeType?: string;
  keyterms?: string[];
}): Promise<SttResult> {
  const apiKey = getSarvamApiKey();
  let baseMime = mimeType.split(";")[0].trim().toLowerCase() || "audio/webm";
  if (baseMime === "video/mp4") baseMime = "audio/mp4";
  const extMap: Record<string, string> = {
    "audio/webm": "webm",
    "audio/ogg": "ogg",
    "audio/opus": "opus",
    "audio/mp4": "mp4",
    "audio/m4a": "m4a",
    "audio/x-m4a": "m4a",
    "audio/aac": "aac",
    "audio/x-aac": "aac",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/wave": "wav",
    "audio/mpeg": "mp3",
    "audio/mp3": "mp3",
  };
  const ext = extMap[baseMime] || "webm";

  const started = Date.now();
  const callStt = async (model: "saaras:v4" | "saaras:v3", includeKeyterms: boolean) => {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(audioBuffer)], { type: baseMime }), `audio.${ext}`);
    form.append("model", model);
    form.append("mode", "codemix");
    form.append("language_code", "unknown");
    if (includeKeyterms && keyterms.length > 0 && model === "saaras:v4") {
      form.append("keyterms", JSON.stringify(keyterms.slice(0, 50)));
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20_000);
    try {
      const res = await fetch(`${SARVAM_BASE_URL}/speech-to-text`, {
        method: "POST",
        headers: { "api-subscription-key": apiKey },
        body: form,
        signal: ctrl.signal,
      });
      const json = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, json };
    } finally {
      clearTimeout(timer);
    }
  };

  let resp = await callStt("saaras:v4", true);
  let modelUsed = "saaras:v4";

  // Retry cleanly on v4 without keyterms or fallback to v3 if needed
  if (!resp.ok && resp.status === 400 && keyterms.length > 0) {
    resp = await callStt("saaras:v4", false);
  }
  if (!resp.ok && resp.status >= 400 && resp.status !== 401 && resp.status !== 403) {
    resp = await callStt("saaras:v3", false);
    modelUsed = "saaras:v3";
  }

  if (!resp.ok) {
    const msg =
      resp.json?.error?.message ||
      resp.json?.message ||
      `Sarvam STT failed with status ${resp.status}`;
    throw new Error(msg);
  }

  return {
    transcript: typeof resp.json?.transcript === "string" ? resp.json.transcript.trim() : "",
    languageCode: resp.json?.language_code ?? null,
    languageProbability:
      typeof resp.json?.language_probability === "number"
        ? resp.json.language_probability
        : null,
    modelUsed,
    latencyMs: Date.now() - started,
  };
}

export function pickBulbulSpeaker(
  languageCode: SupportedLanguage,
  gender: "female" | "male" = "female"
): { v4Speaker: string; v3Speaker: string } {
  if (languageCode === "en-IN") {
    return gender === "male"
      ? { v4Speaker: "dev_en_conversational", v3Speaker: "shubh" }
      : { v4Speaker: "aparna_en_companion", v3Speaker: "kavitha" };
  }
  return gender === "male"
    ? { v4Speaker: "charan_te_companion", v3Speaker: "shubh" }
    : { v4Speaker: "kavitha_te_conversation", v3Speaker: "kavitha" };
}

export interface TtsResult {
  audioBuffer: Buffer;
  mimeType: string;
  modelUsed: string;
  latencyMs: number;
}

export async function synthesizeSpeech({
  text,
  languageCode = "te-IN",
  gender = "female",
  pace = 1.04,
}: {
  text: string;
  languageCode?: SupportedLanguage;
  gender?: "female" | "male";
  pace?: number;
}): Promise<TtsResult> {
  const apiKey = getSarvamApiKey();
  const cleanText = String(text || "").trim().slice(0, 2400);
  if (!cleanText) {
    throw new Error("TTS text is empty.");
  }

  // Ensure Telugu TTS speaks all digits/times/percentages/currencies in English
  const spokenText =
    languageCode === "te-IN"
      ? formatNumbersInEnglishForTeluguSpeech(cleanText)
      : cleanText;

  const { v4Speaker, v3Speaker } = pickBulbulSpeaker(languageCode, gender);
  const started = Date.now();

  // Fast path: Bulbul v4-flash HTTP Stream (~350-600ms)
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 14_000);
  try {
    const streamRes = await fetch(`${SARVAM_BASE_URL}/text-to-speech/stream`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify({
        text: spokenText,
        target_language_code: languageCode,
        model: "bulbul:v4-flash",
        speaker: v4Speaker,
        pace,
        speech_sample_rate: 22050,
        output_audio_codec: "mp3",
        enable_preprocessing: true,
      }),
      signal: ctrl.signal,
    });

    if (streamRes.ok) {
      const buf = Buffer.from(await streamRes.arrayBuffer());
      if (buf.length > 200) {
        return {
          audioBuffer: buf,
          mimeType: "audio/mpeg",
          modelUsed: "bulbul:v4-flash/stream",
          latencyMs: Date.now() - started,
        };
      }
    }
  } catch {
    // Fallback below to bulbul:v3 REST
  } finally {
    clearTimeout(timer);
  }

  // Reliable fallback: Bulbul v3 REST endpoint
  const ctrl2 = new AbortController();
  const timer2 = setTimeout(() => ctrl2.abort(), 16_000);
  try {
    const restRes = await fetch(`${SARVAM_BASE_URL}/text-to-speech`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify({
        text: spokenText,
        language_code: languageCode,
        model: "bulbul:v3",
        speaker: v3Speaker,
        pace,
        speech_sample_rate: 22050,
        output_audio_codec: "mp3",
        enable_preprocessing: true,
      }),
      signal: ctrl2.signal,
    });

    const json = await restRes.json().catch(() => ({}));
    if (!restRes.ok || !Array.isArray(json?.audios) || !json.audios[0]) {
      throw new Error(json?.error?.message || json?.message || "Sarvam TTS failed.");
    }
    return {
      audioBuffer: Buffer.from(json.audios[0], "base64"),
      mimeType: "audio/mpeg",
      modelUsed: "bulbul:v3",
      latencyMs: Date.now() - started,
    };
  } finally {
    clearTimeout(timer2);
  }
}

export async function parseIntentWithSarvamLLM({
  transcript,
  role,
  knownSubjects,
  knownLocations,
  knownCanteenItems,
}: {
  transcript: string;
  role: string;
  knownSubjects: string[];
  knownLocations: string[];
  knownCanteenItems: string[];
}): Promise<{
  intent: string;
  subject?: string;
  periods?: number[];
  missDays?: number;
  fromLocation?: string;
  toLocation?: string;
  canteenItem?: string;
  registerScope?: string;
} | null> {
  let apiKey: string;
  try {
    apiKey = getSarvamApiKey();
  } catch {
    return null;
  }

  const systemPrompt = `You are a fast JSON intent extractor for VOX, a Telugu/Tenglish/English college assistant.
User role: ${role}.
Known subjects: ${knownSubjects.slice(0, 20).join(", ")}.
Known campus locations: ${knownLocations.join(", ")}.
Known canteen items: ${knownCanteenItems.slice(0, 20).join(", ")}.

Output ONLY valid JSON with one of these intents:
- "attendance_summary" (overall % or safe skip count)
- "attendance_subject" (set "subject" from known subjects)
- "attendance_simulate_periods" (set "periods": [1..8])
- "attendance_simulate_days" (set "missDays": integer, e.g. 1 for tomorrow)
- "attendance_register" (set "registerScope": "this_week" | "today" | "yesterday")
- "attendance_eod" (end of day projection)
- "next_class"
- "next_free_period" (staff free period)
- "staff_schedule"
- "navigate" (set "fromLocation" and "toLocation" from known campus locations)
- "navigate_next_class" (set "fromLocation" from known campus locations)
- "canteen_price" (set "canteenItem")
- "club_list" (asking what clubs exist or listing campus clubs)
- "club_info" (asking about a specific club, its meetings, or how to join)
- "club_update" (club_leader speaking to describe or update their own club announcement)
- "hierarchy_submit" (student/club_leader submitting a leave, on-duty, hackathon, or venue approval request)
- "hierarchy_status" (checking pending or submitted approval request status in the hierarchy)
- "hierarchy_decide" (official approving, forwarding to Deputy HOD/HOD, requesting changes, or rejecting a request)
- "unknown"

Examples:
"nenu library daggara unnanu next class ekkada" -> {"intent":"navigate_next_class","fromLocation":"library"}
"repu rakapothe attendance entha untundi" -> {"intent":"attendance_simulate_days","missDays":1}
"6th and 7th period skip chesthe" -> {"intent":"attendance_simulate_periods","periods":[6,7]}
"biryani entha" -> {"intent":"canteen_price","canteenItem":"biryani"}`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3_000);
  try {
    const res = await fetch(`${SARVAM_BASE_URL}/v2/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify({
        model: "sarvam-105b",
        reasoning_effort: "none",
        temperature: 0.1,
        max_tokens: 150,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: transcript },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const content = String(data?.choices?.[0]?.message?.content || "").trim();
    const match = content.match(/\{[\s\S]*\}/);
    if (!match) return null;
    return JSON.parse(match[0]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function answerGeneralQueryWithSarvamLLM({
  transcript,
  languageStyle,
  collegeName,
  profileSummary,
  campusContext,
}: {
  transcript: string;
  languageStyle: "te" | "en" | "tenglish";
  collegeName: string;
  profileSummary: string;
  campusContext: string;
}): Promise<string | null> {
  let apiKey: string;
  try {
    apiKey = getSarvamApiKey();
  } catch {
    return null;
  }

  const langRule =
    languageStyle === "en"
      ? "Reply strictly in concise English (1 to 2 sentences)."
      : "Reply in natural conversational Telugu+English (Tenglish) in 1 to 2 short sentences, and ALWAYS write all numbers in English digits (e.g. 9, 10:30, 75), never Telugu number words.";

  const systemPrompt = `You are VOX, a helpful campus voice assistant at ${collegeName}.
Signed-in user: ${profileSummary}.
Campus info: ${campusContext}.
Rules:
- Answer ONLY what the user asked, directly and concisely.
- Do NOT list unrelated features or give unsolicited tips unless the user asks for help.
- ${langRule}`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4_000);
  try {
    const res = await fetch(`${SARVAM_BASE_URL}/v2/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify({
        model: "sarvam-105b",
        reasoning_effort: "none",
        temperature: 0.2,
        max_tokens: 140,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: transcript },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const content = String(data?.choices?.[0]?.message?.content || "").trim();
    return content || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function translateClubPitchToEnglish(text: string): Promise<string | null> {
  if (!/[\u0C00-\u0C7F]/.test(text)) return text;
  let apiKey: string;
  try {
    apiKey = getSarvamApiKey();
  } catch {
    return null;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3_000);
  try {
    const res = await fetch(`${SARVAM_BASE_URL}/v2/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify({
        model: "sarvam-105b",
        reasoning_effort: "none",
        temperature: 0.1,
        max_tokens: 140,
        messages: [
          {
            role: "system",
            content:
              "Translate the following campus club announcement accurately into concise, natural English in 1 to 2 sentences. Return ONLY the English translation.",
          },
          { role: "user", content: text },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const content = String(data?.choices?.[0]?.message?.content || "").trim();
    return content || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
