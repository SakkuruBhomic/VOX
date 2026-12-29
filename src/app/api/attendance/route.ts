import { NextRequest, NextResponse } from "next/server";
import { getDefaultCollegeId } from "@/config";
import { getAttendanceSummary } from "@/services/attendance/attendanceService";
import { PortalError } from "@/services/attendance/webprosStaffAjax";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/services/auth/session";

export async function GET(req: NextRequest) {
  const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  const rollNo =
    req.nextUrl.searchParams.get("rollNo") ||
    req.nextUrl.searchParams.get("roll") ||
    (profile?.role === "student" ? profile.id : "");
  const collegeId =
    req.nextUrl.searchParams.get("collegeId") ||
    profile?.collegeId ||
    getDefaultCollegeId();
  const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";

  if (!rollNo) {
    return NextResponse.json({ error: "Roll number is required." }, { status: 400 });
  }

  try {
    const data = await getAttendanceSummary(collegeId, rollNo, { forceRefresh });
    return NextResponse.json(data);
  } catch (err) {
    if (err instanceof PortalError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Attendance lookup failed." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
    const body = await req.json();
    const rollNo = String(
      body?.rollNo || body?.studentId || (profile?.role === "student" ? profile.id : "")
    ).trim();
    const collegeId = String(
      body?.collegeId || profile?.collegeId || getDefaultCollegeId()
    ).trim();
    const forceRefresh = Boolean(body?.refresh);

    if (!rollNo) {
      return NextResponse.json({ error: "Roll number is required." }, { status: 400 });
    }

    const data = await getAttendanceSummary(collegeId, rollNo, { forceRefresh });
    return NextResponse.json(data);
  } catch (err) {
    if (err instanceof PortalError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Attendance lookup failed." },
      { status: 500 }
    );
  }
}
