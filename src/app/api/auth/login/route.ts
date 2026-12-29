import { NextRequest, NextResponse } from "next/server";
import { getDefaultCollegeId } from "@/config";
import { AuthError, loginStaff, loginStudent } from "@/services/auth/authService";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/services/auth/session";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const collegeId = String(body?.collegeId || getDefaultCollegeId()).trim();
    const loginType = String(body?.loginType || body?.role || "student").toLowerCase();

    if (loginType === "student") {
      const rollNo = String(body?.rollNo || body?.id || "").trim();
      const { profile, attendance } = await loginStudent(collegeId, rollNo);
      const token = createSessionToken(profile);
      const res = NextResponse.json({ success: true, profile, attendance });
      res.cookies.set(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });
      return res;
    }

    if (
      loginType === "staff" ||
      loginType === "canteen" ||
      loginType === "club_leader" ||
      loginType === "class_coordinator" ||
      loginType === "deputy_hod" ||
      loginType === "hod" ||
      loginType === "admin"
    ) {
      const staffId = String(body?.staffId || body?.id || "").trim();
      const password = String(body?.password || "");
      const { profile } = await loginStaff(collegeId, staffId, password);
      const token = createSessionToken(profile);
      const res = NextResponse.json({ success: true, profile });
      res.cookies.set(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });
      return res;
    }

    return NextResponse.json(
      { success: false, error: "Invalid login type." },
      { status: 400 }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: err.message },
        { status: err.status }
      );
    }
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Authentication failed.",
      },
      { status: 500 }
    );
  }
}
