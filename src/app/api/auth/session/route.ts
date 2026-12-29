import { NextRequest, NextResponse } from "next/server";
import { getAttendanceSummary } from "@/services/attendance/attendanceService";
import { getClubById } from "@/services/clubs/clubService";
import { isOfficialHierarchyRole, listHierarchyRequests } from "@/services/hierarchy/hierarchyService";
import { getStaffDashboardSummary } from "@/services/staff/staffService";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/services/auth/session";

export async function GET(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const profile = verifySessionToken(token);
  if (!profile) {
    return NextResponse.json({ authenticated: false, profile: null });
  }

  const includeData = req.nextUrl.searchParams.get("includeData") === "1";
  if (!includeData) {
    return NextResponse.json({ authenticated: true, profile });
  }

  if (profile.role === "student") {
    try {
      const attendance = await getAttendanceSummary(profile.collegeId, profile.id);
      return NextResponse.json({ authenticated: true, profile, attendance });
    } catch {
      return NextResponse.json({ authenticated: true, profile, attendance: null });
    }
  }

  if (profile.role === "staff") {
    const staffSummary = await getStaffDashboardSummary(profile.collegeId, profile);
    return NextResponse.json({ authenticated: true, profile, staffSummary });
  }

  if (profile.role === "club_leader" && profile.clubId) {
    const club = getClubById(profile.collegeId, profile.clubId);
    return NextResponse.json({ authenticated: true, profile, club });
  }

  if (isOfficialHierarchyRole(profile.role)) {
    const hierarchySummary = listHierarchyRequests(profile.collegeId, profile);
    return NextResponse.json({ authenticated: true, profile, hierarchySummary });
  }

  return NextResponse.json({ authenticated: true, profile });
}
