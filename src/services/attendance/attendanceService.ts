import { getCollegeConfig } from "@/config";
import type {
  AttendanceRecord,
  CollegeConfig,
  DaywiseEntry,
  SubjectAttendance,
} from "@/types/campus";
import { fetchCollegeAttendance } from "./portalAdapter";

export interface SkipOrNeedResult {
  isSafe: boolean;
  count: number;
  pct: number;
  days: number;
  remainderPeriods: number;
}

export interface SimulateSkipOptions {
  periods?: number[];       // 1-indexed periods today e.g. [6, 7]
  missDays?: number;        // e.g. 1 for tomorrow
  targetDate?: string;      // ISO YYYY-MM-DD (e.g. tomorrow)
  upcomingPeriodsCount?: number; // generic "skip 3 periods"
  forceRefresh?: boolean;
}

export interface SimulateSkipResult {
  rollNo: string;
  mode: "periods_today" | "day_absent" | "upcoming_count";
  targetDateIso?: string;
  isHolidayOrSunday?: boolean;
  holidayReason?: string;
  periodsPerDay: number;
  periodsSimulated: number[];
  before: {
    attended: number;
    total: number;
    percentage: number;
    safeSkip: SkipOrNeedResult;
  };
  after: {
    attended: number;
    total: number;
    percentage: number;
    deltaPct: number;
    safeSkip: SkipOrNeedResult;
  };
  lowSubjects: SubjectAttendance[];
}

export interface EodDayProjection {
  isoDate: string;
  prettyDate: string;
  dayName: string;
  mode: "work" | "leave" | "off";
  tag: string;
  attended: number;
  total: number;
  percentage: number;
  isSafe: boolean;
  count: number;
}

export interface ProjectEndOfDayOptions {
  leaveDates?: string[];
  holidayDates?: string[];
  todaySkippedPeriods?: number[];
  forceRefresh?: boolean;
}

export interface ProjectEndOfDayResult {
  rollNo: string;
  periodsPerDay: number;
  todayEndOfDay: EodDayProjection;
  tomorrowProjection: EodDayProjection | null;
  semesterEndProjection: EodDayProjection;
  timeline: EodDayProjection[];
  lowSubjects: SubjectAttendance[];
}

export interface RegisterQueryOptions {
  scope?: "today" | "yesterday" | "this_week" | "last_7_days" | "all";
  forceRefresh?: boolean;
}

export interface RegisterQueryResult {
  rollNo: string;
  scope: string;
  periodsPerDay: number;
  daysEvaluated: number;
  totalPresent: number;
  totalAbsent: number;
  totalUnmarked: number;
  missedDetails: Array<{
    date: string;
    day: string;
    absentPeriods: number[];
    absentCount: number;
  }>;
  todayPeriods: string[];
  lowSubjects: SubjectAttendance[];
}

export function calcSkipOrNeed(
  attended: number,
  total: number,
  threshold = 75,
  periodsPerDay = 8
): SkipOrNeedResult {
  if (total <= 0) {
    return { isSafe: true, count: 0, pct: 0, days: 0, remainderPeriods: 0 };
  }
  const pct = parseFloat(((attended / total) * 100).toFixed(2));
  const frac = threshold / 100;
  if (pct >= threshold) {
    const canSkip = Math.max(0, Math.floor(attended / frac - total));
    return {
      isSafe: true,
      count: canSkip,
      pct,
      days: Math.floor(canSkip / periodsPerDay),
      remainderPeriods: canSkip % periodsPerDay,
    };
  }
  const need = Math.max(0, Math.ceil((frac * total - attended) / (1 - frac)));
  return {
    isSafe: false,
    count: need,
    pct,
    days: Math.floor(need / periodsPerDay),
    remainderPeriods: need % periodsPerDay,
  };
}

function classifySubject(
  raw: { name: string; attended: number; total: number; percentage: number },
  safeThreshold: number,
  warningThreshold: number
): SubjectAttendance {
  const info = calcSkipOrNeed(raw.attended, raw.total, safeThreshold, 1);
  let status: "safe" | "warning" | "critical" = "safe";
  if (raw.total > 0 && raw.percentage < warningThreshold) {
    status = "critical";
  } else if (raw.total > 0 && raw.percentage < safeThreshold) {
    status = "warning";
  }
  return {
    name: raw.name,
    attended: raw.attended,
    total: raw.total,
    percentage: raw.percentage,
    canSkip: info.isSafe ? info.count : 0,
    mustAttend: info.isSafe ? 0 : info.count,
    status,
  };
}

export function getLowAttendanceSubjects(
  subjects: SubjectAttendance[],
  safeThreshold = 75
): SubjectAttendance[] {
  return subjects
    .filter((s) => s.total > 0 && s.percentage < safeThreshold)
    .sort((a, b) => a.percentage - b.percentage);
}

export async function getAttendanceSummary(
  collegeId: string,
  rollNo: string,
  options: { forceRefresh?: boolean } = {}
): Promise<AttendanceRecord> {
  const config = getCollegeConfig(collegeId);
  const raw = await fetchCollegeAttendance(config, rollNo, options);
  const { safeThreshold, warningThreshold } = config.attendance;
  const periodsPerDay = raw.daywise.periodsPerDay || config.attendance.defaultPeriodsPerDay;

  const subjects = raw.subjects.map((s) => classifySubject(s, safeThreshold, warningThreshold));
  const lowSubjects = getLowAttendanceSubjects(subjects, safeThreshold);
  const overallSafe = calcSkipOrNeed(
    raw.overall.attended,
    raw.overall.total,
    safeThreshold,
    periodsPerDay
  );

  const cleanName = (raw.studentName || raw.rollNo)
    .replace(/^Hi\.\.\.\s*/i, "")
    .trim();

  return {
    collegeId: config.id,
    rollNo: raw.rollNo,
    studentName: cleanName,
    course: raw.course,
    semester: raw.semester,
    branch: raw.branch,
    overall: raw.overall,
    subjects,
    lowSubjects,
    periodsPerDay,
    safeSkip: {
      isSafe: overallSafe.isSafe,
      count: overallSafe.count,
      days: overallSafe.days,
      remainderPeriods: overallSafe.remainderPeriods,
    },
    daywise: raw.daywise,
    cached: raw.cached,
    fetchedAt: raw.fetchedAt,
    responseTimeMs: raw.responseTimeMs,
  };
}

export async function getSubjectAttendance(
  collegeId: string,
  rollNo: string,
  subjectQuery: string,
  options: { forceRefresh?: boolean } = {}
): Promise<{
  record: AttendanceRecord;
  matchedSubject: SubjectAttendance | null;
  lowSubjects: SubjectAttendance[];
}> {
  const config = getCollegeConfig(collegeId);
  const record = await getAttendanceSummary(collegeId, rollNo, options);
  const q = subjectQuery.trim().toLowerCase();

  if (!q) {
    return { record, matchedSubject: null, lowSubjects: record.lowSubjects };
  }

  // 1. Check college config subjectAliases
  let targetCanonical: string | null = null;
  for (const [subjName, aliases] of Object.entries(config.attendance.subjectAliases || {})) {
    const allTerms = [subjName.toLowerCase(), ...aliases.map((a) => a.toLowerCase())];
    if (allTerms.some((term) => q === term || q.includes(term) || term.includes(q))) {
      targetCanonical = subjName.toLowerCase();
      break;
    }
  }

  const matchedSubject =
    record.subjects.find((s) => {
      const lower = s.name.toLowerCase();
      if (lower === q) return true;
      if (targetCanonical && lower === targetCanonical) return true;
      if (lower.includes(q) || q.includes(lower)) return true;
      return false;
    }) || null;

  return {
    record,
    matchedSubject,
    lowSubjects: record.lowSubjects,
  };
}

function parseDMY(str: string | null | undefined): Date | null {
  if (!str) return null;
  const m = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatPrettyDate(d: Date): string {
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function getTodayDateIST(configReportDate?: string): Date {
  const parsed = parseDMY(configReportDate);
  if (parsed) {
    parsed.setHours(0, 0, 0, 0);
    return parsed;
  }
  const nowIst = new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" })
  );
  nowIst.setHours(0, 0, 0, 0);
  return nowIst;
}

function getHolidayReason(config: CollegeConfig, dt: Date): string | null {
  if (dt.getDay() === 0) return "Sunday";
  const iso = toIsoDate(dt);
  if ((config.attendance.holidays || []).includes(iso)) {
    return "College Holiday";
  }
  return null;
}

export async function simulateSkip(
  collegeId: string,
  rollNo: string,
  options: SimulateSkipOptions
): Promise<SimulateSkipResult> {
  const config = getCollegeConfig(collegeId);
  const record = await getAttendanceSummary(collegeId, rollNo, {
    forceRefresh: options.forceRefresh,
  });

  const { safeThreshold } = config.attendance;
  const periodsPerDay = record.periodsPerDay;
  const baseAtt = record.overall.attended;
  const baseTotal = record.overall.total;
  const beforeSafe = calcSkipOrNeed(baseAtt, baseTotal, safeThreshold, periodsPerDay);

  const todayPeriods = record.daywise.hasTodayRecord && record.daywise.today
    ? record.daywise.today.periods
    : Array(periodsPerDay).fill("-");

  // Mode 1: Specific periods today e.g. [6, 7]
  if (Array.isArray(options.periods) && options.periods.length > 0) {
    const validPeriods = [...new Set(options.periods)]
      .filter((p) => Number.isInteger(p) && p >= 1 && p <= periodsPerDay)
      .sort((a, b) => a - b);

    let deltaAtt = 0;
    let deltaHeld = 0;

    for (const pNum of validPeriods) {
      const idx = pNum - 1;
      const mark = todayPeriods[idx] || "-";
      if (mark === "-") {
        deltaHeld += 1;
      } else if (mark === "P") {
        // Simulating missing an already-marked Present period (matches web simulator)
        deltaAtt -= 1;
      } else if (mark === "A") {
        // Already absent; if user asks "if I skip P6 & P7", treat as future equivalent if all already marked
        deltaHeld += 0;
      }
    }

    const simAtt = Math.max(0, baseAtt + deltaAtt);
    const simTotal = Math.max(0, baseTotal + deltaHeld);
    const afterSafe = calcSkipOrNeed(simAtt, simTotal, safeThreshold, periodsPerDay);

    return {
      rollNo: record.rollNo,
      mode: "periods_today",
      periodsPerDay,
      periodsSimulated: validPeriods,
      before: {
        attended: baseAtt,
        total: baseTotal,
        percentage: beforeSafe.pct,
        safeSkip: beforeSafe,
      },
      after: {
        attended: simAtt,
        total: simTotal,
        percentage: afterSafe.pct,
        deltaPct: parseFloat((afterSafe.pct - beforeSafe.pct).toFixed(2)),
        safeSkip: afterSafe,
      },
      lowSubjects: record.lowSubjects,
    };
  }

  // Mode 2: Generic upcoming period count e.g. "miss 3 periods"
  if (options.upcomingPeriodsCount && options.upcomingPeriodsCount > 0) {
    const simAtt = baseAtt;
    const simTotal = baseTotal + options.upcomingPeriodsCount;
    const afterSafe = calcSkipOrNeed(simAtt, simTotal, safeThreshold, periodsPerDay);
    return {
      rollNo: record.rollNo,
      mode: "upcoming_count",
      periodsPerDay,
      periodsSimulated: Array.from({ length: options.upcomingPeriodsCount }, (_, i) => i + 1),
      before: {
        attended: baseAtt,
        total: baseTotal,
        percentage: beforeSafe.pct,
        safeSkip: beforeSafe,
      },
      after: {
        attended: simAtt,
        total: simTotal,
        percentage: afterSafe.pct,
        deltaPct: parseFloat((afterSafe.pct - beforeSafe.pct).toFixed(2)),
        safeSkip: afterSafe,
      },
      lowSubjects: record.lowSubjects,
    };
  }

  // Mode 3: Full day(s) absent (e.g. tomorrow or N days) with Sunday & Holiday awareness
  const todayDt = getTodayDateIST(record.daywise.reportDate || record.daywise.todayDate);
  const missDays = Math.max(1, options.missDays || 1);

  if (missDays === 1) {
    const targetDt = options.targetDate
      ? new Date(`${options.targetDate}T00:00:00`)
      : new Date(todayDt.getFullYear(), todayDt.getMonth(), todayDt.getDate() + 1);
    const holidayReason = getHolidayReason(config, targetDt);
    if (holidayReason) {
      return {
        rollNo: record.rollNo,
        mode: "day_absent",
        targetDateIso: toIsoDate(targetDt),
        isHolidayOrSunday: true,
        holidayReason,
        periodsPerDay,
        periodsSimulated: [],
        before: {
          attended: baseAtt,
          total: baseTotal,
          percentage: beforeSafe.pct,
          safeSkip: beforeSafe,
        },
        after: {
          attended: baseAtt,
          total: baseTotal,
          percentage: beforeSafe.pct,
          deltaPct: 0,
          safeSkip: beforeSafe,
        },
        lowSubjects: record.lowSubjects,
      };
    }

    // Account for any remaining unmarked periods today being attended before tomorrow
    const remainingUnmarkedToday = todayPeriods.filter((p) => p === "-").length;
    const simAtt = baseAtt + remainingUnmarkedToday;
    const simTotal = baseTotal + remainingUnmarkedToday + periodsPerDay;
    const afterSafe = calcSkipOrNeed(simAtt, simTotal, safeThreshold, periodsPerDay);

    return {
      rollNo: record.rollNo,
      mode: "day_absent",
      targetDateIso: toIsoDate(targetDt),
      isHolidayOrSunday: false,
      periodsPerDay,
      periodsSimulated: Array.from({ length: periodsPerDay }, (_, i) => i + 1),
      before: {
        attended: baseAtt,
        total: baseTotal,
        percentage: beforeSafe.pct,
        safeSkip: beforeSafe,
      },
      after: {
        attended: simAtt,
        total: simTotal,
        percentage: afterSafe.pct,
        deltaPct: parseFloat((afterSafe.pct - beforeSafe.pct).toFixed(2)),
        safeSkip: afterSafe,
      },
      lowSubjects: record.lowSubjects,
    };
  }

  // Multi-day leave projection (skip Sundays and college holidays while counting N working days missed)
  let workingDaysMissed = 0;
  const cursor = new Date(todayDt);
  cursor.setDate(cursor.getDate() + 1);
  let guard = 0;
  while (workingDaysMissed < missDays && guard < 30) {
    if (!getHolidayReason(config, cursor)) {
      workingDaysMissed++;
    }
    cursor.setDate(cursor.getDate() + 1);
    guard++;
  }

  const remainingUnmarkedToday = todayPeriods.filter((p) => p === "-").length;
  const simAtt = baseAtt + remainingUnmarkedToday;
  const simTotal = baseTotal + remainingUnmarkedToday + workingDaysMissed * periodsPerDay;
  const afterSafe = calcSkipOrNeed(simAtt, simTotal, safeThreshold, periodsPerDay);

  return {
    rollNo: record.rollNo,
    mode: "day_absent",
    periodsPerDay,
    periodsSimulated: Array.from({ length: workingDaysMissed * periodsPerDay }, (_, i) => i + 1),
    before: {
      attended: baseAtt,
      total: baseTotal,
      percentage: beforeSafe.pct,
      safeSkip: beforeSafe,
    },
    after: {
      attended: simAtt,
      total: simTotal,
      percentage: afterSafe.pct,
      deltaPct: parseFloat((afterSafe.pct - beforeSafe.pct).toFixed(2)),
      safeSkip: afterSafe,
    },
    lowSubjects: record.lowSubjects,
  };
}

export async function projectEndOfDay(
  collegeId: string,
  rollNo: string,
  options: ProjectEndOfDayOptions = {}
): Promise<ProjectEndOfDayResult> {
  const config = getCollegeConfig(collegeId);
  const record = await getAttendanceSummary(collegeId, rollNo, {
    forceRefresh: options.forceRefresh,
  });

  const periodsPerDay = record.periodsPerDay;
  const { safeThreshold } = config.attendance;
  const leaveSet = new Set(options.leaveDates || []);
  const holidaySet = new Set([
    ...(config.attendance.holidays || []),
    ...(options.holidayDates || []),
  ]);

  const todayPeriods =
    record.daywise.hasTodayRecord && record.daywise.today
      ? record.daywise.today.periods
      : Array(periodsPerDay).fill("-");

  // Apply any simulated today period skips
  let deltaAtt = 0;
  let deltaHeld = 0;
  let unmarkedBunks = 0;
  for (const pNum of options.todaySkippedPeriods || []) {
    const idx = pNum - 1;
    const mark = todayPeriods[idx] || "-";
    if (mark === "-") {
      deltaHeld += 1;
      unmarkedBunks += 1;
    } else if (mark === "P") {
      deltaAtt -= 1;
    }
  }

  let runningAtt = Math.max(0, record.overall.attended + deltaAtt);
  let runningTotal = Math.max(0, record.overall.total + deltaHeld);

  const todayDate = getTodayDateIST(record.daywise.reportDate || record.daywise.todayDate);
  let endDate = parseDMY(record.daywise.semesterEnd);
  if (!endDate || endDate <= todayDate) {
    endDate = new Date(todayDate);
    endDate.setDate(endDate.getDate() + 45);
  }
  const maxEnd = new Date(todayDate);
  maxEnd.setDate(maxEnd.getDate() + 65);
  if (endDate > maxEnd) endDate = maxEnd;

  const remainingUnmarkedToday = todayPeriods.filter((p) => p === "-").length;
  const timeline: EodDayProjection[] = [];
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  const cursor = new Date(todayDate);
  let dayOffset = 0;

  while (cursor <= endDate) {
    const iso = toIsoDate(cursor);
    const isSunday = cursor.getDay() === 0;
    const isHoliday = holidaySet.has(iso);
    const isLeave = leaveSet.has(iso);

    let mode: "work" | "leave" | "off" = "work";
    if (isSunday || isHoliday) mode = "off";
    else if (isLeave) mode = "leave";

    if (dayOffset === 0) {
      const extraSlots = Math.max(0, remainingUnmarkedToday - unmarkedBunks);
      if (mode === "work") {
        runningAtt += extraSlots;
        runningTotal += extraSlots;
      } else if (mode === "leave") {
        runningTotal += extraSlots;
      }
    } else {
      if (mode === "work") {
        runningAtt += periodsPerDay;
        runningTotal += periodsPerDay;
      } else if (mode === "leave") {
        runningTotal += periodsPerDay;
      }
    }

    const info = calcSkipOrNeed(runningAtt, runningTotal, safeThreshold, periodsPerDay);
    const tag = isSunday ? "Sun" : isHoliday ? "Holiday" : isLeave ? "Leave" : "";

    timeline.push({
      isoDate: iso,
      prettyDate: formatPrettyDate(cursor),
      dayName: dayNames[cursor.getDay()],
      mode,
      tag,
      attended: runningAtt,
      total: runningTotal,
      percentage: info.pct,
      isSafe: info.isSafe,
      count: info.count,
    });

    cursor.setDate(cursor.getDate() + 1);
    dayOffset++;
  }

  return {
    rollNo: record.rollNo,
    periodsPerDay,
    todayEndOfDay: timeline[0],
    tomorrowProjection: timeline[1] || null,
    semesterEndProjection: timeline[timeline.length - 1],
    timeline,
    lowSubjects: record.lowSubjects,
  };
}

export async function getDaywiseRegisterSummary(
  collegeId: string,
  rollNo: string,
  options: RegisterQueryOptions = {}
): Promise<RegisterQueryResult> {
  const record = await getAttendanceSummary(collegeId, rollNo, {
    forceRefresh: options.forceRefresh,
  });
  const scope = options.scope || "this_week";
  const recentDays = record.daywise.recentDays || [];
  const todayDt = getTodayDateIST(record.daywise.reportDate || record.daywise.todayDate);

  let selected: DaywiseEntry[] = [];
  if (scope === "today") {
    selected = record.daywise.today ? [record.daywise.today] : [];
  } else if (scope === "yesterday") {
    const yest = new Date(todayDt);
    yest.setDate(yest.getDate() - 1);
    const yestDmy = formatDmyFromParts(yest);
    selected = recentDays.filter((d) => d.date === yestDmy);
  } else if (scope === "this_week") {
    // Monday (day 1) of current week in IST through today
    const dow = (todayDt.getDay() + 6) % 7; // Mon=0 .. Sun=6
    const weekStart = new Date(todayDt);
    weekStart.setDate(weekStart.getDate() - dow);
    weekStart.setHours(0, 0, 0, 0);
    selected = recentDays.filter((d) => {
      const dt = parseDMY(d.date);
      return dt !== null && dt >= weekStart && dt <= todayDt;
    });
  } else if (scope === "last_7_days") {
    const start = new Date(todayDt);
    start.setDate(start.getDate() - 6);
    selected = recentDays.filter((d) => {
      const dt = parseDMY(d.date);
      return dt !== null && dt >= start && dt <= todayDt;
    });
  } else {
    selected = recentDays;
  }

  let totalPresent = 0;
  let totalAbsent = 0;
  let totalUnmarked = 0;
  const missedDetails: RegisterQueryResult["missedDetails"] = [];

  for (const day of selected) {
    totalPresent += day.presentCount;
    totalAbsent += day.absentCount;
    totalUnmarked += day.unmarkedCount;

    const absentPeriods: number[] = [];
    day.periods.forEach((mark, idx) => {
      if (mark === "A") absentPeriods.push(idx + 1);
    });
    if (absentPeriods.length > 0) {
      missedDetails.push({
        date: day.date,
        day: day.day,
        absentPeriods,
        absentCount: absentPeriods.length,
      });
    }
  }

  return {
    rollNo: record.rollNo,
    scope,
    periodsPerDay: record.periodsPerDay,
    daysEvaluated: selected.length,
    totalPresent,
    totalAbsent,
    totalUnmarked,
    missedDetails,
    todayPeriods: record.daywise.today?.periods || Array(record.periodsPerDay).fill("-"),
    lowSubjects: record.lowSubjects,
  };
}

function formatDmyFromParts(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}
