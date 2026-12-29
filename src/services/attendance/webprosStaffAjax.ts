import crypto from "node:crypto";
import { load } from "cheerio";
import type { CollegeConfig, DaywiseEntry } from "@/types/campus";

const TIMEOUT_MS = 25_000;
const SESSION_MAX_AGE_MS = 25 * 60 * 1000;
const CACHE_TTL_MS = 2 * 60 * 1000;

export interface RawPortalAttendance {
  rollNo: string;
  studentName: string | null;
  course: string | null;
  semester: string | null;
  branch: string | null;
  overall: {
    attended: number;
    total: number;
    percentage: number;
  };
  subjects: Array<{
    name: string;
    attended: number;
    total: number;
    percentage: number;
  }>;
  daywise: {
    semesterStart: string | null;
    semesterEnd: string | null;
    academicYear: string | null;
    reportDate: string;
    periodsPerDay: number;
    todayDate: string;
    hasTodayRecord: boolean;
    today: DaywiseEntry | null;
    latestDay: DaywiseEntry | null;
    recentDays: DaywiseEntry[];
  };
  fetchedAt: string;
  cached: boolean;
  responseTimeMs: number;
}

interface CollegeSessionState {
  sessionCookies: string;
  sessionCreatedAt: number;
  loginPromise: Promise<string> | null;
  rollCache: Map<string, { data: Omit<RawPortalAttendance, "cached" | "responseTimeMs">; cachedAt: number }>;
  inflightLookups: Map<string, Promise<Omit<RawPortalAttendance, "cached" | "responseTimeMs">>>;
}

const collegeSessions = new Map<string, CollegeSessionState>();

function getSessionState(collegeId: string): CollegeSessionState {
  let st = collegeSessions.get(collegeId);
  if (!st) {
    st = {
      sessionCookies: "",
      sessionCreatedAt: 0,
      loginPromise: null,
      rollCache: new Map(),
      inflightLookups: new Map(),
    };
    collegeSessions.set(collegeId, st);
  }
  return st;
}

export class PortalError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function encryptPassword(plaintext: string, aesKey: string): string {
  const key = Buffer.from(aesKey, "utf8");
  const cipher = crypto.createCipheriv("aes-128-cbc", key, key);
  return cipher.update(plaintext, "utf8", "base64") + cipher.final("base64");
}

function mergeCookies(existing: string, setCookieHeaders: string[]): string {
  const jar = new Map<string, string>();
  for (const p of (existing || "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean)) {
    const [n, ...rest] = p.split("=");
    jar.set(n.trim(), rest.join("=").trim());
  }
  for (const header of setCookieHeaders || []) {
    const part = header.split(";")[0].trim();
    const [n, ...rest] = part.split("=");
    jar.set(n.trim(), rest.join("=").trim());
  }
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

function getSetCookies(resp: Response): string[] {
  const headersAny = resp.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headersAny.getSetCookie === "function") return headersAny.getSetCookie();
  const raw = resp.headers.get("set-cookie");
  return raw ? raw.split(/,(?=[^ ])/) : [];
}

async function portalFetch(
  url: string,
  {
    method = "GET",
    body,
    headers = {},
    cookies = "",
  }: {
    method?: string;
    body?: string;
    headers?: Record<string, string>;
    cookies?: string;
  } = {}
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, {
      method,
      headers: {
        "User-Agent": "Mozilla/5.0",
        Accept: "text/html,*/*",
        ...(cookies ? { Cookie: cookies } : {}),
        ...headers,
      },
      body,
      redirect: "manual",
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function extractHidden(html: string, name: string): string {
  const m = html.match(new RegExp(`name="${name}"[^>]*value="([^"]*)"`));
  return m ? m[1] : "";
}

function getPortalCredentials(config: CollegeConfig): { empId: string; empPwd: string } {
  const prefix = config.portal.envCredentialPrefix || "WEBPROS";
  const empId = (process.env[`${prefix}_EMP_ID`] || "").trim();
  const empPwd = process.env[`${prefix}_EMP_PASSWORD`] || "";
  if (!empId || !empPwd) {
    throw new PortalError(
      503,
      `Attendance lookup service for ${config.shortName} is not configured (missing ${prefix}_EMP_ID / ${prefix}_EMP_PASSWORD).`
    );
  }
  return { empId, empPwd };
}

function buildEndpoints(config: CollegeConfig) {
  const base = (config.portal.baseUrl || "").replace(/\/+$/, "");
  const pathname = new URL(base).pathname.replace(/\/+$/, "");
  const encodedReturn = encodeURIComponent(`${pathname}/`);
  return {
    base,
    loginUrl: `${base}/Default.aspx?ReturnUrl=${encodedReturn}`,
    mainUrl: `${base}/main.aspx`,
    performanceAjax: `${base}/ajax/Academics_performance_present,App_Web_performance_present.aspx.a2a1b31c.ashx?_method=ShowPerformance&_session=no`,
    daywiseAjax: `${base}/ajax/Academics_rptstudentdayattendance,App_Web_rptstudentdayattendance.aspx.a2a1b31c.ashx?_method=StudentDaywiseAttendance&_session=no`,
    aesKey: config.portal.aesKey || "8701661282118308",
  };
}

async function performPortalLogin(config: CollegeConfig): Promise<string> {
  const state = getSessionState(config.id);
  const { empId, empPwd } = getPortalCredentials(config);
  const ep = buildEndpoints(config);
  let cookies = "";

  const loginPageRes = await portalFetch(ep.loginUrl);
  if (!loginPageRes.ok && loginPageRes.status !== 302) {
    throw new PortalError(502, `Could not reach ${config.shortName} portal.`);
  }
  cookies = mergeCookies(cookies, getSetCookies(loginPageRes));
  const loginHtml = await loginPageRes.text();

  const viewstate = extractHidden(loginHtml, "__VIEWSTATE");
  const viewstategen = extractHidden(loginHtml, "__VIEWSTATEGENERATOR");
  const eventvalidation = extractHidden(loginHtml, "__EVENTVALIDATION");
  if (!viewstate) {
    throw new PortalError(502, `${config.shortName} portal did not respond as expected.`);
  }

  const encPwd = encryptPassword(empPwd, ep.aesKey);
  const params = new URLSearchParams({
    __VIEWSTATE: viewstate,
    __VIEWSTATEGENERATOR: viewstategen,
    __EVENTVALIDATION: eventvalidation,
    txtId1: empId,
    txtPwd1: encPwd,
    hdnpwd1: encPwd,
    "imgBtn1.x": "15",
    "imgBtn1.y": "10",
  });

  const loginRes = await portalFetch(ep.loginUrl, {
    method: "POST",
    body: params.toString(),
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Referer: ep.loginUrl,
    },
    cookies,
  });
  cookies = mergeCookies(cookies, getSetCookies(loginRes));

  const location = loginRes.headers.get("location") || "";
  if (loginRes.status !== 302 || !location.toLowerCase().includes("main.aspx")) {
    throw new PortalError(503, `${config.shortName} portal authentication failed.`);
  }

  state.sessionCookies = cookies;
  state.sessionCreatedAt = Date.now();
  return cookies;
}

async function ensureSession(config: CollegeConfig, forceRefresh = false): Promise<string> {
  const state = getSessionState(config.id);
  const expired = !state.sessionCookies || Date.now() - state.sessionCreatedAt >= SESSION_MAX_AGE_MS;
  if (!forceRefresh && !expired) {
    return state.sessionCookies;
  }
  if (!state.loginPromise) {
    state.loginPromise = performPortalLogin(config).finally(() => {
      state.loginPromise = null;
    });
  }
  return state.loginPromise;
}

function isSessionExpiredResponse(raw: string): boolean {
  if (!raw || typeof raw !== "string") return true;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  return (
    trimmed.includes("<!DOCTYPE") ||
    trimmed.includes("College Automation Package") ||
    trimmed.includes("txtId1") ||
    trimmed.includes("Session Expired")
  );
}

function unwrapAjaxHtml(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/^'\s*/, "")
    .replace(/\s*'\s*$/, "")
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"')
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n");
}

function parsePerformanceHtml(raw: string, rollNo: string) {
  const html = unwrapAjaxHtml(raw);
  if (!html || html.includes("r.error")) {
    throw new PortalError(502, "Could not retrieve attendance data from the portal.");
  }
  if (/sorry,\s*database\s*error|invalid\s*roll/i.test(html)) {
    throw new PortalError(404, `No attendance record found for roll number ${rollNo}.`);
  }

  const $ = load(html);
  let parsedRoll = rollNo;
  let studentName: string | null = null;
  let course: string | null = null;
  let semester: string | null = null;
  let branch: string | null = null;

  $("table tr").each((_, tr) => {
    const cells = $(tr).children("td");
    for (let i = 0; i < cells.length - 1; i++) {
      const label = $(cells[i]).text().replace(/\s+/g, " ").trim().toLowerCase();
      const val = $(cells[i + 1]).text().replace(/\s+/g, " ").trim();
      if (!val) continue;
      if (label === "rollno:" || label === "roll no:") parsedRoll = val.toUpperCase();
      else if (label === "name:") studentName = val;
      else if (label === "course:") course = val;
      else if (label === "semester:") semester = val;
      else if (label === "branch:") branch = val;
    }
  });

  const subjects: Array<{ name: string; attended: number; total: number; percentage: number }> = [];
  let tableFound = false;
  const totals: { held: number | null; attended: number | null; pct: number | null } = {
    held: null,
    attended: null,
    pct: null,
  };

  $("table.cellBorder tr").each((_, row) => {
    tableFound = true;
    const cells = $(row).find("td");

    if (cells.length === 4 && /total/i.test($(cells[0]).text())) {
      totals.held = parseInt($(cells[1]).text().trim(), 10);
      totals.attended = parseInt($(cells[2]).text().trim(), 10);
      const p = parseFloat($(cells[3]).text().trim());
      if (!Number.isNaN(p)) totals.pct = p;
      return;
    }

    if (cells.length !== 5) return;
    const slNo = $(cells[0]).text().trim();
    if (!/^\d+$/.test(slNo)) return;

    const name = $(cells[1]).text().replace(/\s+/g, " ").trim();
    const held = parseInt($(cells[2]).text().trim(), 10) || 0;
    const attended = parseInt($(cells[3]).text().trim(), 10) || 0;
    const pct = held > 0 ? parseFloat(((attended / held) * 100).toFixed(2)) : 0;

    subjects.push({ name, attended, total: held, percentage: pct });
  });

  if (!tableFound || (!studentName && subjects.length === 0)) {
    throw new PortalError(404, `No attendance record found for roll number ${rollNo}.`);
  }

  let overallAttended = 0;
  let overallHeld = 0;
  for (const s of subjects) {
    overallAttended += s.attended;
    overallHeld += s.total;
  }

  if (Number.isInteger(totals.held) && Number.isInteger(totals.attended)) {
    overallHeld = totals.held!;
    overallAttended = totals.attended!;
  }

  const overallPct =
    overallHeld > 0
      ? totals.pct !== null && !Number.isNaN(totals.pct)
        ? parseFloat(totals.pct.toFixed(2))
        : parseFloat(((overallAttended / overallHeld) * 100).toFixed(2))
      : 0;

  return {
    rollNo: parsedRoll,
    studentName,
    course,
    semester,
    branch,
    overall: {
      attended: overallAttended,
      total: overallHeld,
      percentage: overallPct,
    },
    subjects,
  };
}

export function getTodayIST(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.day}/${map.month}/${map.year}`;
}

function normalizePeriodMark(rawText: string): string {
  const t = (rawText || "").replace(/\s+/g, "").toUpperCase();
  if (t === "P" || t === "PRESENT") return "P";
  if (t === "A" || t === "AB" || t === "ABSENT") return "A";
  return "-";
}

export function resolvePeriodsForRoll(
  config: CollegeConfig,
  rollNo: string,
  detectedPeriodsPerDay: number | null = null
): number {
  const normalized = String(rollNo || "").trim().toUpperCase();
  const byPrefix = config.attendance.periodsByPrefix || {};
  for (const [prefix, count] of Object.entries(byPrefix)) {
    if (normalized.startsWith(prefix)) {
      return count;
    }
  }
  if (detectedPeriodsPerDay && detectedPeriodsPerDay > 0) {
    return detectedPeriodsPerDay;
  }
  return config.attendance.defaultPeriodsPerDay || 8;
}

function parseDaywiseHtml(raw: string, rollNo: string, config: CollegeConfig) {
  const html = unwrapAjaxHtml(raw);
  const todayIST = getTodayIST();
  const defaultPeriods = resolvePeriodsForRoll(config, rollNo, null);

  const fallback = {
    semesterStart: null as string | null,
    semesterEnd: null as string | null,
    academicYear: null as string | null,
    reportDate: todayIST,
    periodsPerDay: defaultPeriods,
    todayDate: todayIST,
    hasTodayRecord: false,
    today: null as DaywiseEntry | null,
    latestDay: null as DaywiseEntry | null,
    recentDays: [] as DaywiseEntry[],
  };

  if (!html || html.includes("r.error") || /invalid\s*roll/i.test(html)) {
    return fallback;
  }

  const $ = load(html);
  let semesterStart: string | null = null;
  let semesterEnd: string | null = null;
  let academicYear: string | null = null;
  let reportDate = todayIST;

  $("table.reportData2 td").each((_, td) => {
    const text = $(td).text().replace(/\s+/g, " ").trim();
    if (/^Semester Starting Date:/i.test(text)) {
      semesterStart = text.split(":").slice(1).join(":").trim() || null;
    } else if (/^Semester Ending Date:/i.test(text)) {
      semesterEnd = text.split(":").slice(1).join(":").trim() || null;
    } else if (/^Acadamic Year:/i.test(text) || /^Academic Year:/i.test(text)) {
      academicYear = text.split(":").slice(1).join(":").trim() || null;
    } else if (/^Report Generated On:/i.test(text)) {
      reportDate = text.split(":").slice(1).join(":").trim() || todayIST;
    }
  });

  const headerRow = $("tr.reportHeading2WithBackground").first();
  let dateCol = 1;
  let dayCol = 2;
  const periodCols: number[] = [];
  let presentCol = -1;
  let absentCol = -1;

  headerRow.find("td").each((idx, td) => {
    const label = $(td).text().replace(/\s+/g, " ").trim();
    if (/^date$/i.test(label)) dateCol = idx;
    else if (/^day$/i.test(label)) dayCol = idx;
    else if (/^P\d+$/i.test(label)) periodCols.push(idx);
    else if (/present/i.test(label)) presentCol = idx;
    else if (/absent/i.test(label)) absentCol = idx;
  });

  const periodsPerDay = resolvePeriodsForRoll(config, rollNo, periodCols.length || null);
  const days: DaywiseEntry[] = [];

  headerRow
    .parent()
    .find("tr")
    .each((_, tr) => {
      const cells = $(tr).children("td");
      if (cells.length < 5) return;
      const slText = $(cells[0]).text().trim();
      if (!/^\d+$/.test(slText)) return;

      const date = $(cells[dateCol]).text().trim();
      const day = $(cells[dayCol]).text().trim();

      const rawPeriods = periodCols.map((colIdx) => normalizePeriodMark($(cells[colIdx]).text()));
      const periods = Array.from({ length: periodsPerDay }, (_, i) => rawPeriods[i] || "-");

      let presentCount = presentCol >= 0 ? parseInt($(cells[presentCol]).text().trim(), 10) : NaN;
      let absentCount = absentCol >= 0 ? parseInt($(cells[absentCol]).text().trim(), 10) : NaN;
      if (Number.isNaN(presentCount)) presentCount = periods.filter((p) => p === "P").length;
      if (Number.isNaN(absentCount)) absentCount = periods.filter((p) => p === "A").length;
      const unmarkedCount = periods.filter((p) => p === "-").length;

      days.push({
        slNo: parseInt(slText, 10),
        date,
        day,
        periods,
        presentCount,
        absentCount,
        unmarkedCount,
      });
    });

  const todayRow = days.find((d) => d.date === todayIST) || null;
  const latestDay = days.length > 0 ? days[days.length - 1] : null;
  const recentDays = days.slice().reverse();

  return {
    semesterStart,
    semesterEnd,
    academicYear,
    reportDate,
    periodsPerDay,
    todayDate: todayIST,
    hasTodayRecord: Boolean(todayRow),
    today: todayRow,
    latestDay,
    recentDays,
  };
}

async function fetchFromPortalWithSession(config: CollegeConfig, rollNo: string) {
  const ep = buildEndpoints(config);
  let cookies = await ensureSession(config, false);

  const callBoth = async (cookieJar: string) => {
    const commonHeaders = {
      "Content-Type": "text/plain; charset=UTF-8",
      "X-Requested-With": "XMLHttpRequest",
      Referer: ep.mainUrl,
    };
    const [perfRes, dayRes] = await Promise.all([
      portalFetch(ep.performanceAjax, {
        method: "POST",
        body: `RollNo=${encodeURIComponent(rollNo)}`,
        headers: commonHeaders,
        cookies: cookieJar,
      }),
      portalFetch(ep.daywiseAjax, {
        method: "POST",
        body: `rollno=${encodeURIComponent(rollNo)}`,
        headers: commonHeaders,
        cookies: cookieJar,
      }),
    ]);

    const [perfRaw, dayRaw] = await Promise.all([perfRes.text(), dayRes.text()]);
    return { perfRes, dayRes, perfRaw, dayRaw };
  };

  let res = await callBoth(cookies);

  if (
    res.perfRes.status === 302 ||
    res.dayRes.status === 302 ||
    isSessionExpiredResponse(res.perfRaw) ||
    isSessionExpiredResponse(res.dayRaw)
  ) {
    cookies = await ensureSession(config, true);
    res = await callBoth(cookies);
    if (isSessionExpiredResponse(res.perfRaw)) {
      throw new PortalError(502, "College portal session could not be established. Try again.");
    }
  }

  const perfData = parsePerformanceHtml(res.perfRaw, rollNo);
  const daywise = parseDaywiseHtml(res.dayRaw, rollNo, config);

  return {
    ...perfData,
    daywise,
  };
}

export async function lookupWebprosStaffAjax(
  config: CollegeConfig,
  rawRollNo: string,
  forceRefresh = false
): Promise<RawPortalAttendance> {
  const rollNo = rawRollNo.trim().toUpperCase();
  const state = getSessionState(config.id);
  const startedAt = Date.now();

  if (!forceRefresh) {
    const cached = state.rollCache.get(rollNo);
    if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
      return {
        ...cached.data,
        cached: true,
        responseTimeMs: Math.max(1, Date.now() - startedAt),
      };
    }
  }

  let promise = state.inflightLookups.get(rollNo);
  if (!promise) {
    promise = fetchFromPortalWithSession(config, rollNo)
      .then((result) => {
        const payload = {
          ...result,
          fetchedAt: new Date().toISOString(),
        };
        state.rollCache.set(rollNo, { data: payload, cachedAt: Date.now() });
        return payload;
      })
      .finally(() => {
        state.inflightLookups.delete(rollNo);
      });
    state.inflightLookups.set(rollNo, promise);
  }

  const payload = await promise;
  return {
    ...payload,
    cached: false,
    responseTimeMs: Math.max(1, Date.now() - startedAt),
  };
}
