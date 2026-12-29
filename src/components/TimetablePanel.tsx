"use client";

import React, { useEffect, useState } from "react";
import { Calendar, Clock } from "lucide-react";
import type { PeriodTiming, TimetableSlot, UserProfile } from "@/types/campus";

interface TimetablePanelProps {
  profile: UserProfile;
  atClock?: string;
}

const DAYS: TimetableSlot["day"][] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function TimetablePanel({ profile, atClock }: TimetablePanelProps) {
  const [selectedDay, setSelectedDay] = useState<TimetableSlot["day"]>("Mon");
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [timings, setTimings] = useState<PeriodTiming[]>([]);
  const [nextClassInfo, setNextClassInfo] = useState<{
    day: string;
    isToday: boolean;
    slot: TimetableSlot | null;
    timing: PeriodTiming | null;
  } | null>(null);
  const [nextFreeInfo, setNextFreeInfo] = useState<{
    day: string;
    isToday: boolean;
    period: number | null;
    timing: PeriodTiming | null;
  } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams({
      collegeId: profile.collegeId,
      role: profile.role,
    });
    if (profile.role === "staff") params.set("staffId", profile.id);
    else if (profile.section) params.set("sectionId", profile.section);
    if (atClock) params.set("atClock", atClock);

    fetch(`/api/timetable?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.role === "staff") {
          setSlots(d.schedule?.allTeachingSlots || d.schedule?.teachingSlots || []);
          setTimings(
            d.schedule?.periodTimings ||
              (d.schedule?.freePeriods || [])
                .map((f: { timing: PeriodTiming | null }) => f.timing)
                .filter(Boolean)
          );
          if (d.nextClass) setNextClassInfo(d.nextClass);
          if (d.nextFree) setNextFreeInfo(d.nextFree);
          if (d.schedule?.day) setSelectedDay(d.schedule.day);
        } else {
          setSlots(d.timetable?.slots || []);
          setTimings(d.timetable?.periodTimings || []);
          if (d.nextClass) {
            setNextClassInfo(d.nextClass);
            if (d.nextClass.day) setSelectedDay(d.nextClass.day);
          }
        }
      })
      .catch(() => {});
  }, [profile, atClock]);

  const daySlots = slots
    .filter((s) => s.day === selectedDay)
    .sort((a, b) => a.period - b.period);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
      <div
        className="cm-card-sm"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Calendar size={16} style={{ color: "var(--accent)" }} />
          <strong style={{ fontSize: "0.9rem" }}>
            {profile.role === "staff"
              ? `Teaching Schedule (${profile.id})`
              : `Section Timetable (${profile.section || "Default"})`}
          </strong>
        </div>
        <span className="cm-pill warn">Placeholder • Mock JSON Provider (TODO)</span>
      </div>

      {/* Highlighted Next Class & Next Free Period */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: nextFreeInfo ? "1fr 1fr" : "1fr",
          gap: "0.75rem",
        }}
      >
        {nextClassInfo?.slot && (
          <div className="cm-card-sm" style={{ borderColor: "var(--border-strong)" }}>
            <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--accent)" }}>
              NEXT CLASS ({nextClassInfo.isToday ? "TODAY" : nextClassInfo.day.toUpperCase()})
            </div>
            <div style={{ fontSize: "1rem", fontWeight: 800, marginTop: "0.15rem" }}>
              {nextClassInfo.slot.subjectFullName} ({nextClassInfo.slot.subject})
            </div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
              P{nextClassInfo.slot.period} • {nextClassInfo.timing?.startTime}–{nextClassInfo.timing?.endTime} • Room{" "}
              <strong>{nextClassInfo.slot.room}</strong> ({nextClassInfo.slot.building})
            </div>
          </div>
        )}

        {nextFreeInfo && (
          <div className="cm-card-sm" style={{ borderColor: "var(--teal)" }}>
            <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--teal)" }}>
              NEXT FREE PERIOD ({nextFreeInfo.isToday ? "TODAY" : nextFreeInfo.day.toUpperCase()})
            </div>
            <div style={{ fontSize: "1rem", fontWeight: 800, marginTop: "0.15rem" }}>
              {nextFreeInfo.period ? `Period ${nextFreeInfo.period}` : "None"}
            </div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
              {nextFreeInfo.timing
                ? `${nextFreeInfo.timing.startTime} – ${nextFreeInfo.timing.endTime}`
                : "No free period scheduled"}
            </div>
          </div>
        )}
      </div>

      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
        {DAYS.map((d) => (
          <button
            key={d}
            type="button"
            className={`cm-btn ${selectedDay === d ? "cm-btn-primary" : ""}`}
            style={{ height: "32px", fontSize: "0.76rem" }}
            onClick={() => setSelectedDay(d)}
          >
            {d}
          </button>
        ))}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        {daySlots.length === 0 ? (
          <div className="cm-card-sm" style={{ color: "var(--text-muted)", fontSize: "0.84rem" }}>
            No classes listed for {selectedDay}.
          </div>
        ) : (
          daySlots.map((slot, i) => {
            const t = timings.find((x) => x.period === slot.period);
            return (
              <div
                key={i}
                className="cm-card-sm"
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "0.75rem",
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                    <span className="cm-pill mono">P{slot.period}</span>
                    <strong>{slot.subjectFullName}</strong>
                    <span className="cm-pill">{slot.sectionId}</span>
                  </div>
                  <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "0.25rem" }}>
                    {slot.faculty} • Room <strong>{slot.room}</strong>, {slot.building}
                  </div>
                </div>
                {t && (
                  <span className="cm-pill mono">
                    <Clock size={12} /> {t.startTime}–{t.endTime}
                  </span>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
