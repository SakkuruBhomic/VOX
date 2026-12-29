import type { PeriodTiming, TimetableSlot, UserProfile } from "@/types/campus";

export interface NextClassResult {
  status: "upcoming_today" | "next_working_day" | "none";
  day: TimetableSlot["day"];
  slot: TimetableSlot | null;
  timing: PeriodTiming | null;
  isToday: boolean;
  isStub: true;
}

export interface NextFreePeriodResult {
  status: "free_today" | "next_working_day" | "none";
  day: TimetableSlot["day"];
  period: number | null;
  timing: PeriodTiming | null;
  isToday: boolean;
  isStub: true;
}

export interface StaffScheduleSummary {
  staffId: string;
  day: TimetableSlot["day"];
  teachingSlots: Array<TimetableSlot & { timing: PeriodTiming | null }>;
  freePeriods: Array<{ period: number; timing: PeriodTiming | null }>;
  isStub: true;
}

/**
 * Swappable timetable provider interface.
 * TODO: Implement a live ERP / database provider when timetable source is finalized.
 */
export interface ITimetableProvider {
  getTimetable(
    collegeId: string,
    sectionId?: string
  ): Promise<{ sectionId: string; periodTimings: PeriodTiming[]; slots: TimetableSlot[]; isStub: true }>;

  getStaffTimetable(
    collegeId: string,
    staffId: string,
    day?: TimetableSlot["day"],
    atClock?: string
  ): Promise<StaffScheduleSummary>;

  getNextClass(
    collegeId: string,
    user: Pick<UserProfile, "id" | "role" | "section" | "sections">,
    atClock?: string // Optional HH:MM or "Tue 10:15" for demo simulation
  ): Promise<NextClassResult>;

  getNextFreePeriod(
    collegeId: string,
    staffId: string,
    atClock?: string
  ): Promise<NextFreePeriodResult>;
}
