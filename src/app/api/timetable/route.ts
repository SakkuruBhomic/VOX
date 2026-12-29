import { NextRequest, NextResponse } from "next/server";
import { getDefaultCollegeId } from "@/config";
import {
  getNextClass,
  getNextFreePeriod,
  getStaffTimetable,
  getTimetable,
} from "@/services/timetable/mockTimetable";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/services/auth/session";

export async function GET(req: NextRequest) {
  const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  const collegeId =
    req.nextUrl.searchParams.get("collegeId") ||
    profile?.collegeId ||
    getDefaultCollegeId();
  const atClock = req.nextUrl.searchParams.get("atClock") || undefined;
  const roleParam = req.nextUrl.searchParams.get("role") || profile?.role || "student";

  if (roleParam === "staff" || req.nextUrl.searchParams.get("staffId")) {
    const staffId = req.nextUrl.searchParams.get("staffId") || profile?.id || "FAC101";
    const dayParam = req.nextUrl.searchParams.get("day") as
      | "Mon"
      | "Tue"
      | "Wed"
      | "Thu"
      | "Fri"
      | "Sat"
      | undefined;
    const [schedule, nextClass, nextFree] = await Promise.all([
      getStaffTimetable(collegeId, staffId, dayParam || undefined, atClock),
      getNextClass(collegeId, { id: staffId, role: "staff" }, atClock),
      getNextFreePeriod(collegeId, staffId, atClock),
    ]);
    return NextResponse.json({ role: "staff", schedule, nextClass, nextFree });
  }

  const sectionId = req.nextUrl.searchParams.get("sectionId") || profile?.section;
  const [timetable, nextClass] = await Promise.all([
    getTimetable(collegeId, sectionId),
    getNextClass(
      collegeId,
      { id: profile?.id || "STUDENT", role: "student", section: sectionId },
      atClock
    ),
  ]);
  return NextResponse.json({ role: "student", timetable, nextClass });
}
