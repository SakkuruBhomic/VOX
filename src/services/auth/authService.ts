import { getCollegeConfig } from "@/config";
import { getAttendanceSummary } from "@/services/attendance/attendanceService";
import { PortalError } from "@/services/attendance/webprosStaffAjax";
import type { AttendanceRecord, UserProfile } from "@/types/campus";

export class AuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function deriveYearFromRoll(rollNo: string): number {
  const prefix = rollNo.slice(0, 2);
  if (prefix === "26") return 1;
  if (prefix === "25") return 2;
  if (prefix === "24") return 3;
  if (prefix === "23") return 4;
  return 1;
}

function deriveBranchAndSection(
  collegeId: string,
  rollNo: string,
  portalBranch: string | null
): { department: string; section: string } {
  const config = getCollegeConfig(collegeId);
  const code = rollNo.slice(6, 8);
  const mapped = config.attendance.branchCodeMap?.[code];
  if (mapped) {
    return {
      department: mapped.department,
      section: mapped.defaultSection,
    };
  }
  if (portalBranch && /computer/i.test(portalBranch)) {
    return { department: "CSE", section: config.timetable.defaultSection };
  }
  return {
    department: portalBranch || "CSE",
    section: config.timetable.defaultSection,
  };
}

export async function loginStudent(
  collegeId: string,
  rawRollNo: string
): Promise<{ profile: UserProfile; attendance: AttendanceRecord }> {
  const config = getCollegeConfig(collegeId);
  const rollNo = String(rawRollNo || "").trim().toUpperCase();
  if (!rollNo) {
    throw new AuthError(400, "Roll number is required.");
  }

  try {
    const attendance = await getAttendanceSummary(config.id, rollNo);
    const { department, section } = deriveBranchAndSection(
      config.id,
      attendance.rollNo,
      attendance.branch
    );
    const profile: UserProfile = {
      role: "student",
      collegeId: config.id,
      id: attendance.rollNo,
      name: attendance.studentName || attendance.rollNo,
      department,
      year: deriveYearFromRoll(attendance.rollNo),
      semester: attendance.semester || undefined,
      section,
      subjects: attendance.subjects.filter((s) => s.total > 0).map((s) => s.name),
    };
    return { profile, attendance };
  } catch (err) {
    if (err instanceof PortalError) {
      throw new AuthError(err.status, err.message);
    }
    throw err;
  }
}

export async function loginStaff(
  collegeId: string,
  rawStaffId: string,
  rawPassword: string
): Promise<{ profile: UserProfile }> {
  const config = getCollegeConfig(collegeId);
  const staffId = String(rawStaffId || "").trim().toUpperCase();
  const password = String(rawPassword || "");

  if (!staffId || !password) {
    throw new AuthError(400, "Staff ID and password are required.");
  }

  const account = config.staffAccounts.find(
    (acc) => acc.id.toUpperCase() === staffId
  );

  if (!account || account.password !== password) {
    throw new AuthError(401, "Invalid staff ID or password.");
  }

  const profile: UserProfile = {
    role: account.role,
    collegeId: config.id,
    id: account.id,
    name: account.name,
    department: account.department,
    title: account.title,
    subjects: account.subjects || [],
    sections: account.sections || [],
    section: account.sections?.[0],
    canteenId: account.canteenId,
    canteenName: account.canteenName,
    clubId: account.clubId,
    clubName: account.clubName,
  };

  return { profile };
}
