import { NextRequest, NextResponse } from "next/server";
import { getDefaultCollegeId } from "@/config";
import {
  findShortestPath,
  getCampusGraph,
  navigateToNextClass,
} from "@/services/navigation/navigationService";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/services/auth/session";

export async function GET(req: NextRequest) {
  const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  const collegeId =
    req.nextUrl.searchParams.get("collegeId") ||
    profile?.collegeId ||
    getDefaultCollegeId();

  const graph = getCampusGraph(collegeId);
  return NextResponse.json({ collegeId, graph });
}

export async function POST(req: NextRequest) {
  try {
    const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
    const body = await req.json();
    const collegeId = String(
      body?.collegeId || profile?.collegeId || getDefaultCollegeId()
    ).trim();

    if (body?.toNextClass) {
      const targetUser = profile || {
        id: "STUDENT",
        role: "student" as const,
        section: body?.sectionId,
      };
      const result = await navigateToNextClass(
        collegeId,
        targetUser,
        String(body?.from || "main-gate"),
        body?.atClock
      );
      return NextResponse.json(result);
    }

    const from = String(body?.from || "main-gate").trim();
    const to = String(body?.to || "").trim();
    if (!to) {
      return NextResponse.json({ error: "Destination is required." }, { status: 400 });
    }
    const route = findShortestPath(collegeId, from, to);
    return NextResponse.json({ route });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Navigation lookup failed." },
      { status: 500 }
    );
  }
}
