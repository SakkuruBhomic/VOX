import { NextRequest, NextResponse } from "next/server";
import { getDefaultCollegeId } from "@/config";
import { projectEndOfDay, simulateSkip } from "@/services/attendance/attendanceService";
import { PortalError } from "@/services/attendance/webprosStaffAjax";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/services/auth/session";

export async function POST(req: NextRequest) {
  try {
    const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
    const body = await req.json();
    const rollNo = String(
      body?.rollNo || (profile?.role === "student" ? profile.id : "")
    ).trim();
    const collegeId = String(
      body?.collegeId || profile?.collegeId || getDefaultCollegeId()
    ).trim();

    if (!rollNo) {
      return NextResponse.json({ error: "Roll number is required." }, { status: 400 });
    }

    if (body?.mode === "eod") {
      const eod = await projectEndOfDay(collegeId, rollNo, {
        leaveDates: Array.isArray(body?.leaveDates) ? body.leaveDates : [],
        holidayDates: Array.isArray(body?.holidayDates) ? body.holidayDates : [],
        todaySkippedPeriods: Array.isArray(body?.todaySkippedPeriods)
          ? body.todaySkippedPeriods
          : [],
      });
      return NextResponse.json(eod);
    }

    const sim = await simulateSkip(collegeId, rollNo, {
      periods: Array.isArray(body?.periods) ? body.periods : undefined,
      missDays: typeof body?.missDays === "number" ? body.missDays : undefined,
      targetDate: typeof body?.targetDate === "string" ? body.targetDate : undefined,
      upcomingPeriodsCount:
        typeof body?.upcomingPeriodsCount === "number"
          ? body.upcomingPeriodsCount
          : undefined,
    });
    return NextResponse.json(sim);
  } catch (err) {
    if (err instanceof PortalError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Simulation failed." },
      { status: 500 }
    );
  }
}
