import type { CollegeConfig } from "@/types/campus";
import {
  getTodayIST,
  lookupWebprosStaffAjax,
  PortalError,
  resolvePeriodsForRoll,
  type RawPortalAttendance,
} from "./webprosStaffAjax";

function formatDmyFromDate(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function createMockPortalAttendance(config: CollegeConfig, rollNo: string): RawPortalAttendance {
  const periodsPerDay = resolvePeriodsForRoll(config, rollNo, null);
  const today = new Date();
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  const subjects = [
    { name: "OS", attended: 34, total: 42, percentage: 80.95 },
    { name: "DBMS", attended: 28, total: 40, percentage: 70.0 },
    { name: "CN", attended: 31, total: 38, percentage: 81.58 },
    { name: "DAA", attended: 26, total: 37, percentage: 70.27 },
    { name: "OS LAB", attended: 20, total: 22, percentage: 90.91 },
    { name: "DBMS LAB", attended: 19, total: 21, percentage: 90.48 },
  ];

  const attended = subjects.reduce((a, s) => a + s.attended, 0);
  const total = subjects.reduce((a, s) => a + s.total, 0);
  const percentage = parseFloat(((attended / total) * 100).toFixed(2));

  const recentDays = [];
  for (let i = 0; i < 6; i++) {
    const dt = new Date(today);
    dt.setDate(dt.getDate() - i);
    if (dt.getDay() === 0) continue;
    const periods = Array.from({ length: periodsPerDay }, (_, idx) => {
      if (i === 0 && idx >= Math.floor(periodsPerDay / 2)) return "-";
      if (i === 1 && (idx === 5 || idx === 6)) return "A";
      if (i === 2 && idx === 3) return "A";
      return "P";
    });
    recentDays.push({
      slNo: 10 - i,
      date: formatDmyFromDate(dt),
      day: dayNames[dt.getDay()],
      periods,
      presentCount: periods.filter((p) => p === "P").length,
      absentCount: periods.filter((p) => p === "A").length,
      unmarkedCount: periods.filter((p) => p === "-").length,
    });
  }

  const todayIST = getTodayIST();
  const todayEntry = recentDays.find((d) => d.date === todayIST) || null;
  const endDt = new Date(today);
  endDt.setDate(endDt.getDate() + 42);

  return {
    rollNo: rollNo.toUpperCase(),
    studentName: `${config.shortName} Demo Student (${rollNo.toUpperCase()})`,
    course: "B.Tech",
    semester: "IV Sem",
    branch: "Computer Science and Engineering",
    overall: { attended, total, percentage },
    subjects,
    daywise: {
      semesterStart: "01/08/2026",
      semesterEnd: formatDmyFromDate(endDt),
      academicYear: "2026-27",
      reportDate: todayIST,
      periodsPerDay,
      todayDate: todayIST,
      hasTodayRecord: Boolean(todayEntry),
      today: todayEntry,
      latestDay: recentDays[0] || null,
      recentDays,
    },
    fetchedAt: new Date().toISOString(),
    cached: false,
    responseTimeMs: 4,
  };
}

export async function fetchCollegeAttendance(
  config: CollegeConfig,
  rawRollNo: string,
  options: { forceRefresh?: boolean } = {}
): Promise<RawPortalAttendance> {
  const rollNo = String(rawRollNo || "").trim().toUpperCase();
  const regex = new RegExp(config.attendance.rollFormatRegex, "i");
  if (!rollNo || !regex.test(rollNo)) {
    throw new PortalError(
      400,
      `Please enter a valid ${config.shortName} roll number (e.g. ${config.attendance.rollExample}).`
    );
  }

  if (config.portal.adapter === "webpros-staff-ajax") {
    return lookupWebprosStaffAjax(config, rollNo, Boolean(options.forceRefresh));
  }

  if (config.portal.adapter === "mock") {
    return createMockPortalAttendance(config, rollNo);
  }

  throw new PortalError(501, `Portal adapter "${config.portal.adapter}" is not wired yet.`);
}
