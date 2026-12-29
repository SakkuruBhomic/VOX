import { NextRequest, NextResponse } from "next/server";
import { getCollegeConfig, getDefaultCollegeId } from "@/config";
import { listMenuItems } from "@/services/canteen/canteenService";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/services/auth/session";
import { detectResponseLanguage } from "@/services/voice/languageDetector";
import { transcribeAudio } from "@/services/voice/sarvamClient";

const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const MIN_AUDIO_BYTES = 120;

export async function POST(req: NextRequest) {
  try {
    const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
    const collegeId = profile?.collegeId || getDefaultCollegeId();
    const config = getCollegeConfig(collegeId);

    let audioBuffer: Buffer;
    let mimeType = "audio/webm";

    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      if (!file || !(file instanceof Blob)) {
        return NextResponse.json({ error: "No audio file provided." }, { status: 400 });
      }
      const explicitMime = formData.get("mimeType");
      mimeType =
        (typeof explicitMime === "string" && explicitMime.trim()) ||
        file.type ||
        "audio/webm";
      audioBuffer = Buffer.from(await file.arrayBuffer());
    } else {
      const body = await req.json();
      const rawB64 = String(body?.audioBase64 || "").trim();
      if (!rawB64) {
        return NextResponse.json({ error: "No audio recording provided." }, { status: 400 });
      }
      mimeType = String(body?.mimeType || "audio/webm");
      const cleaned = rawB64.replace(/^data:[^;]+;base64,/, "");
      audioBuffer = Buffer.from(cleaned, "base64");
    }

    if (audioBuffer.length < MIN_AUDIO_BYTES) {
      return NextResponse.json(
        { error: "Recording was too short or silent. Please speak again." },
        { status: 400 }
      );
    }
    if (audioBuffer.length > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: "Recording is too large. Please keep queries under 20 seconds." },
        { status: 413 }
      );
    }

    // Build dynamic campus keyterms from active college config
    const keyterms = Array.from(
      new Set([
        config.shortName,
        "attendance",
        "period",
        "skip",
        "next class",
        "free period",
        "Aakash Block",
        "Vayu Block",
        "Prudhvi Block",
        "Teja Block",
        "Varun Block",
        "Agni Block",
        "Aryabatta Center",
        "Abdul Kalam Center",
        "Library",
        "DSP Lab",
        "Drawing Hall",
        ...config.campusGraph.nodes
          .filter((n) => !n.floor || n.floor === 0)
          .map((n) => n.name)
          .slice(0, 8),
        ...Object.keys(config.attendance.subjectAliases || {}).slice(0, 10),
        ...listMenuItems(collegeId)
          .map((i) => i.itemName)
          .slice(0, 10),
      ])
    ).slice(0, 48);

    const stt = await transcribeAudio({ audioBuffer, mimeType, keyterms });
    const detected = detectResponseLanguage(stt.transcript, stt.languageCode);

    return NextResponse.json({
      success: true,
      transcript: stt.transcript,
      languageCode: stt.languageCode,
      languageProbability: stt.languageProbability,
      detectedLanguage: detected,
      modelUsed: stt.modelUsed,
      sttMs: stt.latencyMs,
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Speech recognition failed.",
      },
      { status: 502 }
    );
  }
}
