import { NextRequest, NextResponse } from "next/server";
import { getDefaultCollegeId } from "@/config";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/services/auth/session";
import { handleVoiceQuery } from "@/services/voice/intentRouter";
import type { UserProfile } from "@/types/campus";

export async function POST(req: NextRequest) {
  try {
    const cookieProfile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
    const body = await req.json();
    const transcript = String(body?.transcript || "").trim();
    if (!transcript) {
      return NextResponse.json(
        { error: "Transcript or query text is required." },
        { status: 400 }
      );
    }

    const profile: UserProfile | null =
      cookieProfile ||
      (body?.profile && body.profile.id && body.profile.role
        ? (body.profile as UserProfile)
        : null);

    if (!profile) {
      return NextResponse.json(
        { error: "Please sign in as Student or Staff first." },
        { status: 401 }
      );
    }

    if (!profile.collegeId) {
      profile.collegeId = getDefaultCollegeId();
    }

    const result = await handleVoiceQuery({
      transcript,
      saarasLanguageCode: body?.languageCode ?? null,
      profile,
      atClock: typeof body?.atClock === "string" ? body.atClock : undefined,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Query processing failed.",
      },
      { status: 500 }
    );
  }
}
