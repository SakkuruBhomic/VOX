import { NextRequest, NextResponse } from "next/server";
import { getDefaultCollegeId } from "@/config";
import {
  findClubByQuery,
  getClubById,
  listClubs,
  updateClubProfile,
} from "@/services/clubs/clubService";
import { detectResponseLanguage } from "@/services/voice/languageDetector";
import { translateClubPitchToEnglish } from "@/services/voice/sarvamClient";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/services/auth/session";

export async function GET(req: NextRequest) {
  const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  const collegeId =
    req.nextUrl.searchParams.get("collegeId") ||
    profile?.collegeId ||
    getDefaultCollegeId();

  const q = req.nextUrl.searchParams.get("q");
  if (q && q.trim()) {
    const club = findClubByQuery(collegeId, q.trim());
    return NextResponse.json({
      club,
      clubs: listClubs(collegeId),
    });
  }

  return NextResponse.json({
    clubs: listClubs(collegeId),
  });
}

export async function POST(req: NextRequest) {
  const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!profile || profile.role !== "club_leader" || !profile.clubId) {
    return NextResponse.json(
      { error: "Only signed-in Club Leaders can update club announcements." },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const existing = getClubById(profile.collegeId, profile.clubId);
    if (!existing) {
      return NextResponse.json({ error: "Club profile not found." }, { status: 404 });
    }

    const spokenText = typeof body?.spokenPitch === "string" ? body.spokenPitch.trim() : "";
    let pitchEn = typeof body?.pitchEn === "string" ? body.pitchEn.trim() : undefined;
    let pitchTe = typeof body?.pitchTe === "string" ? body.pitchTe.trim() : undefined;

    if (spokenText) {
      const hasTeluguScript = /[\u0C00-\u0C7F]/.test(spokenText);
      const detected = detectResponseLanguage(spokenText, body?.saarasLanguageCode);
      if (detected.style === "en") {
        pitchEn = spokenText;
        if (pitchTe === undefined) {
          pitchTe = spokenText;
        }
      } else {
        pitchTe = spokenText;
        if (pitchEn === undefined) {
          if (hasTeluguScript) {
            pitchEn = (await translateClubPitchToEnglish(spokenText)) || existing.pitchEn;
          } else {
            pitchEn = spokenText;
          }
        }
      }
    }

    const updated = updateClubProfile(profile.collegeId, profile.clubId, {
      meetingDay: body?.meetingDay,
      meetingTime: body?.meetingTime,
      room: body?.room,
      nodeId: body?.nodeId,
      pitchEn,
      pitchTe,
      highlights: Array.isArray(body?.highlights) ? body.highlights : undefined,
      joinOpen: body?.joinOpen,
      fromVoice: Boolean(body?.fromVoice || spokenText),
    });

    return NextResponse.json({
      success: true,
      club: updated,
      clubs: listClubs(profile.collegeId),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update club." },
      { status: 400 }
    );
  }
}

export async function PUT(req: NextRequest) {
  return POST(req);
}
