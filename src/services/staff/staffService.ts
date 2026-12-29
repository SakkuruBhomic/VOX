import { getNextClass, getNextFreePeriod, getStaffTimetable } from "@/services/timetable/mockTimetable";
import type { TimetableSlot, UserProfile } from "@/types/campus";

export async function getStaffDashboardSummary(
  collegeId: string,
  profile: UserProfile,
  atClock?: string
) {
  const [schedule, nextClass, nextFree] = await Promise.all([
    getStaffTimetable(collegeId, profile.id),
    getNextClass(collegeId, profile, atClock),
    getNextFreePeriod(collegeId, profile.id, atClock),
  ]);

  return {
    staff: profile,
    schedule,
    nextClass,
    nextFree,
  };
}

export async function getStaffDaySchedule(
  collegeId: string,
  staffId: string,
  day?: TimetableSlot["day"]
) {
  return getStaffTimetable(collegeId, staffId, day);
}
