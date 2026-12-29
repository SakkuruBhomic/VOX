import { NextRequest, NextResponse } from "next/server";
import { getDefaultCollegeId } from "@/config";
import { getDaywiseRegisterSummary } from "@/services/attendance/attendanceService";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/services/auth/session";

export async function GET(req: NextRequest) {
  const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  const rollNo =
    req.nextUrl.searchParams.get("rollNo") ||
    (profile?.role === "student" ? profile.id : "");
  const collegeId =
    req.nextUrl.searchParams.get("collegeId") ||
    profile?.collegeId ||
    getDefaultCollegeId();
  const scope = (req.nextUrl.searchParams.get("scope") || "this_week") as
    | "today"
    | "yesterday"
    | "this_week"
    | "last_7_days"
    | "all";

  if (!rollNo) {
    return NextResponse.json({ error: "Roll number is required." }, { status: 400 });
  }

  try {
    const result = await getDaywiseRegisterSummary(collegeId, rollNo, { scope });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Register query failed." },
      { status: 500 }
    );
  }
}
