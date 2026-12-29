import { NextRequest, NextResponse } from "next/server";
import { synthesizeSpeech } from "@/services/voice/sarvamClient";
import type { SupportedLanguage } from "@/types/campus";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const text = String(body?.text || "").trim();
    if (!text) {
      return NextResponse.json({ error: "Text is required for TTS." }, { status: 400 });
    }

    const rawLang = String(body?.languageCode || "te-IN");
    const languageCode: SupportedLanguage = rawLang.startsWith("en") ? "en-IN" : "te-IN";
    const gender = body?.gender === "male" ? "male" : "female";
    const pace = typeof body?.pace === "number" ? body.pace : 1.04;

    const tts = await synthesizeSpeech({ text, languageCode, gender, pace });

    return new NextResponse(new Uint8Array(tts.audioBuffer), {
      status: 200,
      headers: {
        "Content-Type": tts.mimeType,
        "Cache-Control": "no-store",
        "X-TTS-Latency-Ms": String(tts.latencyMs),
        "X-TTS-Model": tts.modelUsed,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Speech synthesis failed.",
      },
      { status: 502 }
    );
  }
}
