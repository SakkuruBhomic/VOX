import { getCollegeConfig } from "@/config";
import type { PeriodTiming, TimetableSlot, UserProfile } from "@/types/campus";
import type {
  ITimetableProvider,
  NextClassResult,
  NextFreePeriodResult,
  StaffScheduleSummary,
} from "./provider";

const WORKING_DAYS: TimetableSlot["day"][] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function parseClockContext(atClock?: string): {
  day: TimetableSlot["day"] | "Sun";
  minutesOfDay: number;
} {
  if (atClock && atClock.trim()) {
    const dayMatch = atClock.match(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/i);
    const timeMatch = atClock.match(/(\d{1,2}):(\d{2})/);
    const nowIst = new Date(
      new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" })
    );
    const dayNames: Array<TimetableSlot["day"] | "Sun"> = [
      "Sun",
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
    ];
    const day = dayMatch
      ? ((dayMatch[1].charAt(0).toUpperCase() + dayMatch[1].slice(1, 3).toLowerCase()) as
          | TimetableSlot["day"]
          | "Sun")
      : dayNames[nowIst.getDay()];
    const minutesOfDay = timeMatch
      ? parseInt(timeMatch[1], 10) * 60 + parseInt(timeMatch[2], 10)
      : nowIst.getHours() * 60 + nowIst.getMinutes();
    return { day, minutesOfDay };
  }

  const nowIst = new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" })
  );
  const dayNames: Array<TimetableSlot["day"] | "Sun"> = [
    "Sun",
    "Mon",
    "Tue",
    "Wed",
    "Thu",
    "Fri",
    "Sat",
  ];
  return {
    day: dayNames[nowIst.getDay()],
    minutesOfDay: nowIst.getHours() * 60 + nowIst.getMinutes(),
  };
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map((n) => parseInt(n, 10));
  return h * 60 + m;
}

function nextWorkingDay(day: TimetableSlot["day"] | "Sun"): TimetableSlot["day"] {
  if (day === "Sun" || day === "Sat") return "Mon";
  const idx = WORKING_DAYS.indexOf(day);
  return WORKING_DAYS[(idx + 1) % WORKING_DAYS.length];
}

function findTiming(timings: PeriodTiming[], period: number): PeriodTiming | null {
  return timings.find((t) => t.period === period) || null;
}

/**
 * TODO: Swap this mock JSON provider with real ERP / college timetable feed
 * once the timetable data source is finalized.
 */
class MockTimetableProvider implements ITimetableProvider {
  async getTimetable(collegeId: string, sectionId?: string) {
    const config = getCollegeConfig(collegeId);
    const targetSection = sectionId || config.timetable.defaultSection;
    let slots = config.timetable.slots.filter(
      (s) => s.sectionId.toUpperCase() === targetSection.toUpperCase()
    );
    if (slots.length === 0) {
      slots = config.timetable.slots.filter(
        (s) => s.sectionId.toUpperCase() === config.timetable.defaultSection.toUpperCase()
      );
    }
    return {
      sectionId: targetSection,
      periodTimings: config.periodTimings,
      slots,
      isStub: true as const,
    };
  }

  async getStaffTimetable(
    collegeId: string,
    staffId: string,
    day?: TimetableSlot["day"],
    atClock?: string
  ): Promise<StaffScheduleSummary> {
    const config = getCollegeConfig(collegeId);
    const { day: currentDay } = parseClockContext(atClock);
    const targetDay: TimetableSlot["day"] =
      day || (currentDay === "Sun" ? "Mon" : currentDay);

    const allTeaching = config.timetable.slots
      .filter((s) => s.facultyId.toUpperCase() === staffId.toUpperCase())
      .map((s) => ({
        ...s,
        timing: findTiming(config.periodTimings, s.period),
      }));

    const teaching = allTeaching
      .filter((s) => s.day === targetDay)
      .sort((a, b) => a.period - b.period);

    const busyPeriods = new Set(teaching.map((s) => s.period));
    const freePeriods = config.periodTimings
      .filter((t) => !busyPeriods.has(t.period))
      .map((t) => ({ period: t.period, timing: t }));

    return {
      staffId,
      day: targetDay,
      teachingSlots: teaching,
      freePeriods,
      isStub: true,
      ...( { allTeachingSlots: allTeaching, periodTimings: config.periodTimings } as Record<string, unknown> ),
    };
  }

  async getNextClass(
    collegeId: string,
    user: Pick<UserProfile, "id" | "role" | "section" | "sections">,
    atClock?: string
  ): Promise<NextClassResult> {
    const config = getCollegeConfig(collegeId);
    const { day, minutesOfDay } = parseClockContext(atClock);

    const candidates =
      user.role === "staff"
        ? config.timetable.slots.filter(
            (s) => s.facultyId.toUpperCase() === user.id.toUpperCase()
          )
        : (() => {
            const sec = user.section || config.timetable.defaultSection;
            const filtered = config.timetable.slots.filter(
              (s) => s.sectionId.toUpperCase() === sec.toUpperCase()
            );
            return filtered.length > 0
              ? filtered
              : config.timetable.slots.filter(
                  (s) =>
                    s.sectionId.toUpperCase() ===
                    config.timetable.defaultSection.toUpperCase()
                );
          })();

    if (day !== "Sun") {
      const todayUpcoming = candidates
        .filter((s) => {
          if (s.day !== day) return false;
          const t = findTiming(config.periodTimings, s.period);
          if (!t) return false;
          // Upcoming if class starts after now or started within last 15 mins
          return toMinutes(t.startTime) + 15 >= minutesOfDay;
        })
        .sort((a, b) => a.period - b.period);

      if (todayUpcoming.length > 0) {
        const slot = todayUpcoming[0];
        return {
          status: "upcoming_today",
          day,
          slot,
          timing: findTiming(config.periodTimings, slot.period),
          isToday: true,
          isStub: true,
        };
      }
    }

    // Fallback to next working day so evening/Sunday demos always return useful answer
    let checkDay = nextWorkingDay(day);
    for (let i = 0; i < WORKING_DAYS.length; i++) {
      const nextSlots = candidates
        .filter((s) => s.day === checkDay)
        .sort((a, b) => a.period - b.period);
      if (nextSlots.length > 0) {
        const slot = nextSlots[0];
        return {
          status: "next_working_day",
          day: checkDay,
          slot,
          timing: findTiming(config.periodTimings, slot.period),
          isToday: false,
          isStub: true,
        };
      }
      checkDay = nextWorkingDay(checkDay);
    }

    return {
      status: "none",
      day: day === "Sun" ? "Mon" : day,
      slot: null,
      timing: null,
      isToday: false,
      isStub: true,
    };
  }

  async getNextFreePeriod(
    collegeId: string,
    staffId: string,
    atClock?: string
  ): Promise<NextFreePeriodResult> {
    const config = getCollegeConfig(collegeId);
    const { day, minutesOfDay } = parseClockContext(atClock);

    const getFreeForDay = (targetDay: TimetableSlot["day"], minMinutes: number) => {
      const busy = new Set(
        config.timetable.slots
          .filter(
            (s) =>
              s.facultyId.toUpperCase() === staffId.toUpperCase() &&
              s.day === targetDay
          )
          .map((s) => s.period)
      );
      return config.periodTimings.find(
        (t) => !busy.has(t.period) && toMinutes(t.endTime) > minMinutes
      );
    };

    if (day !== "Sun") {
      const todayFree = getFreeForDay(day, minutesOfDay);
      if (todayFree) {
        return {
          status: "free_today",
          day,
          period: todayFree.period,
          timing: todayFree,
          isToday: true,
          isStub: true,
        };
      }
    }

    const nextDay = nextWorkingDay(day);
    const nextFree = getFreeForDay(nextDay, 0);
    if (nextFree) {
      return {
        status: "next_working_day",
        day: nextDay,
        period: nextFree.period,
        timing: nextFree,
        isToday: false,
        isStub: true,
      };
    }

    return {
      status: "none",
      day: nextDay,
      period: null,
      timing: null,
      isToday: false,
      isStub: true,
    };
  }
}

const provider: ITimetableProvider = new MockTimetableProvider();

export const getTimetable = provider.getTimetable.bind(provider);
export const getStaffTimetable = provider.getStaffTimetable.bind(provider);
export const getNextClass = provider.getNextClass.bind(provider);
export const getNextFreePeriod = provider.getNextFreePeriod.bind(provider);
