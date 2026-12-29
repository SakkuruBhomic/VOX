"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarCheck2, RefreshCw, Search } from "lucide-react";
import type { AttendanceRecord } from "@/types/campus";

interface AttendanceDashboardProps {
  record: AttendanceRecord;
  onRefresh: () => void;
  refreshing?: boolean;
}

export default function AttendanceDashboard({
  record,
  onRefresh,
  refreshing = false,
}: AttendanceDashboardProps) {
  const [todayOverrides, setTodayOverrides] = useState<Record<number, "miss" | "attend">>({});
  const [filter, setFilter] = useState<"all" | "low" | "safe">("all");
  const [search, setSearch] = useState("");
  const [subTab, setSubTab] = useState<"subjects" | "register" | "planner">("subjects");
  const [subjOffsets, setSubjOffsets] = useState<Record<string, number>>({});
  const [simDaysOff, setSimDaysOff] = useState(0);

  useEffect(() => {
    setTodayOverrides({});
    setSubjOffsets({});
    setSimDaysOff(0);
  }, [record.rollNo]);

  const periodsPerDay = record.periodsPerDay || 8;
  const todayPeriods = useMemo(() => {
    if (record.daywise?.hasTodayRecord && record.daywise.today?.periods) {
      return Array.from({ length: periodsPerDay }, (_, i) => record.daywise.today!.periods[i] || "-");
    }
    return Array(periodsPerDay).fill("-");
  }, [record, periodsPerDay]);

  const simTotals = useMemo(() => {
    let deltaAtt = 0;
    let deltaHeld = 0;
    for (let i = 0; i < periodsPerDay; i++) {
      const real = todayPeriods[i];
      const ov = todayOverrides[i];
      if (!ov) continue;
      if (real === "-" && ov === "miss") deltaHeld += 1;
      else if (real === "P" && ov === "miss") deltaAtt -= 1;
      else if (real === "A" && ov === "attend") deltaAtt += 1;
    }
    deltaHeld += simDaysOff * periodsPerDay;

    const attended = Math.max(0, record.overall.attended + deltaAtt);
    const total = Math.max(0, record.overall.total + deltaHeld);
    const pct = total > 0 ? parseFloat(((attended / total) * 100).toFixed(2)) : 0;
    const isSafe = pct >= 75;
    const count = isSafe
      ? Math.max(0, Math.floor(attended / 0.75 - total))
      : Math.max(0, Math.ceil((0.75 * total - attended) / 0.25));
    return {
      attended,
      total,
      pct,
      isSafe,
      count,
      days: Math.floor(count / periodsPerDay),
      rem: count % periodsPerDay,
      hasSim: Object.keys(todayOverrides).length > 0 || simDaysOff > 0,
    };
  }, [record, todayPeriods, todayOverrides, simDaysOff, periodsPerDay]);

  const filteredSubjects = useMemo(() => {
    return record.subjects
      .filter((s) => {
        if (filter === "low") return s.total > 0 && s.percentage < 75;
        if (filter === "safe") return s.total === 0 || s.percentage >= 75;
        return true;
      })
      .filter((s) =>
        search.trim() ? s.name.toLowerCase().includes(search.trim().toLowerCase()) : true
      )
      .sort((a, b) => {
        if (a.total === 0 && b.total > 0) return 1;
        if (b.total === 0 && a.total > 0) return -1;
        return a.percentage - b.percentage;
      });
  }, [record.subjects, filter, search]);

  const circumference = 2 * Math.PI * 44;
  const strokeOffset =
    circumference - (Math.min(100, Math.max(0, simTotals.pct)) / 100) * circumference;

  const meterColor =
    simTotals.pct >= 75
      ? "var(--safe)"
      : simTotals.pct >= 65
        ? "var(--warn)"
        : "var(--crit)";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      {/* Proactive <75% Alert */}
      {record.lowSubjects.length > 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: "0.65rem",
            padding: "0.75rem 0.9rem",
            borderRadius: "12px",
            background: "var(--crit-soft)",
            border: "1.5px solid var(--crit)",
          }}
        >
          <AlertTriangle size={18} style={{ color: "var(--crit)", flexShrink: 0, marginTop: 2 }} />
          <div style={{ fontSize: "0.82rem" }}>
            <strong style={{ color: "var(--crit)" }}>
              Below 75% Alert ({record.lowSubjects.length} subject
              {record.lowSubjects.length > 1 ? "s" : ""}):
            </strong>{" "}
            {record.lowSubjects
              .map((s) => `${s.name} (${s.percentage.toFixed(1)}%, need ${s.mustAttend})`)
              .join(" • ")}
          </div>
        </div>
      )}

      {/* Dual Hero Overview */}
      <div className="cm-grid-2">
        <div className="cm-card-sm" style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
          <svg width="104" height="104" viewBox="0 0 104 104" style={{ flexShrink: 0 }}>
            <circle
              cx="52"
              cy="52"
              r="44"
              fill="none"
              stroke="var(--border)"
              strokeWidth="8"
            />
            <circle
              cx="52"
              cy="52"
              r="44"
              fill="none"
              stroke={meterColor}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeOffset}
              transform="rotate(-90 52 52)"
              style={{ transition: "stroke-dashoffset 0.4s ease" }}
            />
            <text
              x="52"
              y="55"
              textAnchor="middle"
              fill="currentColor"
              fontSize="16"
              fontWeight="800"
              className="mono"
            >
              {simTotals.pct.toFixed(1)}%
            </text>
          </svg>
          <div>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 700 }}>
              {simTotals.hasSim ? "SIMULATED OVERALL" : "OVERALL STANDING"}
            </div>
            <div className="mono" style={{ fontSize: "1.25rem", fontWeight: 800 }}>
              {simTotals.attended} / {simTotals.total}
            </div>
            <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
              {record.course} • {record.semester} • {periodsPerDay} periods/day
            </div>
          </div>
        </div>

        <div
          className="cm-card-sm"
          style={{
            background: simTotals.isSafe ? "var(--safe-soft)" : "var(--crit-soft)",
            borderColor: simTotals.isSafe ? "var(--safe)" : "var(--crit)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "0.74rem", fontWeight: 800, textTransform: "uppercase" }}>
              {simTotals.isSafe ? "Periods You Can Skip" : "Periods Needed for 75%"}
            </span>
            <button
              type="button"
              className="cm-btn"
              style={{ height: "28px", padding: "0 0.55rem", fontSize: "0.72rem" }}
              onClick={onRefresh}
              disabled={refreshing}
              title="Sync fresh from portal"
            >
              <RefreshCw size={12} /> {refreshing ? "Syncing…" : "Sync"}
            </button>
          </div>
          <div className="mono" style={{ fontSize: "2rem", fontWeight: 800, lineHeight: 1.1 }}>
            {simTotals.count}
          </div>
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
            <span className={`cm-pill ${simTotals.isSafe ? "safe" : "crit"} mono`}>
              {simTotals.days}d {simTotals.rem}p
            </span>
            <span className="cm-pill mono">
              {record.cached ? "Cached" : `Live ${record.responseTimeMs}ms`}
            </span>
          </div>
        </div>
      </div>

      {/* Today's P1..P8 Live Period Strip & Quick Simulator */}
      <div className="cm-card-sm">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.5rem",
            marginBottom: "0.6rem",
            flexWrap: "wrap",
          }}
        >
          <div style={{ fontSize: "0.82rem", fontWeight: 700 }}>
            Today&apos;s P1–P{periodsPerDay} Register (Tap to simulate skip/attend)
          </div>
          <div style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
            <button
              type="button"
              className={`cm-btn ${simDaysOff === 1 ? "cm-btn-danger" : ""}`}
              style={{ height: "28px", fontSize: "0.72rem" }}
              onClick={() => setSimDaysOff((d) => (d === 1 ? 0 : 1))}
            >
              {simDaysOff === 1 ? "Tomorrow: Absent ✓" : "Simulate Skip Tomorrow"}
            </button>
            {simTotals.hasSim && (
              <button
                type="button"
                className="cm-btn"
                style={{ height: "28px", fontSize: "0.72rem" }}
                onClick={() => {
                  setTodayOverrides({});
                  setSimDaysOff(0);
                }}
              >
                Reset
              </button>
            )}
          </div>
        </div>
        <div className="periods-grid">
          {todayPeriods.map((mark, idx) => {
            const ov = todayOverrides[idx];
            const simCls = ov === "miss" ? "sim-miss" : ov === "attend" ? "sim-attend" : "";
            return (
              <button
                key={idx}
                type="button"
                className={`period-tile ${mark} ${simCls}`}
                onClick={() => {
                  setTodayOverrides((prev) => {
                    const next = { ...prev };
                    if (next[idx]) delete next[idx];
                    else next[idx] = mark === "A" ? "attend" : "miss";
                    return next;
                  });
                }}
              >
                <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", fontWeight: 700 }}>
                  P{idx + 1}
                </div>
                <div className="mono" style={{ fontSize: "0.95rem", fontWeight: 800 }}>
                  {mark === "-" ? "—" : mark}
                </div>
                {ov && (
                  <div style={{ fontSize: "0.64rem", fontWeight: 700 }}>
                    {ov === "miss" ? "Sim Skip" : "Sim +1"}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sub-navigation: Subjects / Daywise Register / EOD Planner */}
      <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
        <button
          type="button"
          className={`module-tab ${subTab === "subjects" ? "active" : ""}`}
          onClick={() => setSubTab("subjects")}
        >
          Subjects ({record.subjects.length})
        </button>
        <button
          type="button"
          className={`module-tab ${subTab === "register" ? "active" : ""}`}
          onClick={() => setSubTab("register")}
        >
          Daywise P1–P{periodsPerDay} Register
        </button>
        <button
          type="button"
          className={`module-tab ${subTab === "planner" ? "active" : ""}`}
          onClick={() => setSubTab("planner")}
        >
          <CalendarCheck2 size={14} /> End-of-Day Projection
        </button>
      </div>

      {subTab === "subjects" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ position: "relative", flex: 1, minWidth: "180px" }}>
              <Search
                size={14}
                style={{
                  position: "absolute",
                  left: "0.75rem",
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--text-muted)",
                }}
              />
              <input
                className="cm-input"
                style={{ height: "36px", paddingLeft: "2.1rem", fontSize: "0.82rem" }}
                placeholder="Search subjects…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {(["all", "low", "safe"] as const).map((f) => (
              <button
                key={f}
                type="button"
                className={`cm-btn ${filter === f ? "cm-btn-primary" : ""}`}
                style={{ height: "34px", fontSize: "0.76rem" }}
                onClick={() => setFilter(f)}
              >
                {f === "all" ? "All" : f === "low" ? "Below 75%" : "Safe ≥75%"}
              </button>
            ))}
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))",
              gap: "0.65rem",
              maxHeight: "390px",
              overflowY: "auto",
              paddingRight: "0.2rem",
            }}
          >
            {filteredSubjects.map((s) => {
              const off = subjOffsets[s.name] || 0;
              const simAtt = off >= 0 ? s.attended + off : s.attended;
              const simHeld = off >= 0 ? s.total + off : s.total + Math.abs(off);
              const simPct = simHeld > 0 ? (simAtt / simHeld) * 100 : s.percentage;
              const fillColor =
                s.total === 0 || simPct >= 75
                  ? "var(--safe)"
                  : simPct >= 65
                    ? "var(--warn)"
                    : "var(--crit)";
              return (
                <div key={s.name} className="cm-card-sm">
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                    <strong style={{ fontSize: "0.86rem" }}>{s.name}</strong>
                    <span
                      className="mono"
                      style={{ fontSize: "0.86rem", fontWeight: 800, color: fillColor }}
                    >
                      {simHeld > 0 ? `${simPct.toFixed(1)}%` : "—"}
                    </span>
                  </div>
                  <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }} className="mono">
                    {simAtt} / {simHeld} held
                  </div>
                  <div className="progress-track">
                    <div className="progress-mark-75" />
                    <div
                      className="progress-fill"
                      style={{
                        width: `${Math.min(100, simPct)}%`,
                        background: fillColor,
                      }}
                    />
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: "0.74rem",
                    }}
                  >
                    <span style={{ color: fillColor, fontWeight: 700 }}>
                      {s.total === 0
                        ? "Not started"
                        : simPct >= 75
                          ? `Skip ${Math.max(0, Math.floor(simAtt / 0.75 - simHeld))}`
                          : `Need ${Math.max(0, Math.ceil((0.75 * simHeld - simAtt) / 0.25))}`}
                    </span>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                      <button
                        type="button"
                        className="cm-btn"
                        style={{ height: "24px", padding: "0 0.45rem", fontSize: "0.72rem" }}
                        onClick={() =>
                          setSubjOffsets((p) => ({
                            ...p,
                            [s.name]: Math.max(-5, (p[s.name] || 0) - 1),
                          }))
                        }
                      >
                        −1
                      </button>
                      <span className="mono" style={{ fontSize: "0.72rem", minWidth: "24px", textAlign: "center" }}>
                        {off >= 0 ? `+${off}` : off}
                      </span>
                      <button
                        type="button"
                        className="cm-btn"
                        style={{ height: "24px", padding: "0 0.45rem", fontSize: "0.72rem" }}
                        onClick={() =>
                          setSubjOffsets((p) => ({
                            ...p,
                            [s.name]: Math.min(10, (p[s.name] || 0) + 1),
                          }))
                        }
                      >
                        +1
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {subTab === "register" && (
        <div
          className="cm-card-sm cm-table-scroll"
          style={{ maxHeight: "340px", overflowY: "auto", padding: "0.6rem" }}
        >
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.76rem" }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)" }}>
                <th style={{ padding: "0.4rem" }}>Date</th>
                <th style={{ padding: "0.4rem" }}>Day</th>
                {Array.from({ length: periodsPerDay }, (_, i) => (
                  <th key={i} style={{ padding: "0.35rem", textAlign: "center" }}>
                    P{i + 1}
                  </th>
                ))}
                <th style={{ padding: "0.4rem" }}>P/A</th>
              </tr>
            </thead>
            <tbody>
              {(record.daywise?.recentDays || []).slice(0, 14).map((row) => (
                <tr key={row.date} style={{ borderBottom: "1px solid var(--border)" }}>
                  <td className="mono" style={{ padding: "0.4rem" }}>{row.date}</td>
                  <td style={{ padding: "0.4rem" }}>{row.day}</td>
                  {Array.from({ length: periodsPerDay }, (_, i) => {
                    const m = row.periods[i] || "-";
                    const col =
                      m === "P" ? "var(--safe)" : m === "A" ? "var(--crit)" : "var(--text-muted)";
                    return (
                      <td
                        key={i}
                        className="mono"
                        style={{ padding: "0.35rem", textAlign: "center", color: col, fontWeight: 700 }}
                      >
                        {m === "-" ? "—" : m}
                      </td>
                    );
                  })}
                  <td className="mono" style={{ padding: "0.4rem" }}>
                    {row.presentCount}P / {row.absentCount}A
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === "planner" && (
        <div className="cm-card-sm">
          <p style={{ fontSize: "0.83rem", color: "var(--text-secondary)", marginBottom: "0.65rem" }}>
            End-of-day projection adds remaining unmarked periods today and assumes{" "}
            <strong>{periodsPerDay} classes/working day</strong> (skipping Sundays &amp; configured college holidays).
          </p>
          <div className="cm-grid-2">
            <div style={{ padding: "0.7rem", borderRadius: "10px", background: "var(--bg)", border: "1.5px solid var(--border-subtle)" }}>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 700 }}>
                IF YOU ATTEND NEXT WORKING DAY
              </div>
              <div className="mono" style={{ fontSize: "1.3rem", fontWeight: 800, color: "var(--safe)" }}>
                {(
                  ((simTotals.attended + periodsPerDay) /
                    Math.max(1, simTotals.total + periodsPerDay)) *
                  100
                ).toFixed(2)}
                %
              </div>
            </div>
            <div style={{ padding: "0.7rem", borderRadius: "10px", background: "var(--bg)", border: "1.5px solid var(--border-subtle)" }}>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 700 }}>
                IF YOU SKIP NEXT WORKING DAY
              </div>
              <div className="mono" style={{ fontSize: "1.3rem", fontWeight: 800, color: "var(--warn)" }}>
                {(
                  (simTotals.attended / Math.max(1, simTotals.total + periodsPerDay)) *
                  100
                ).toFixed(2)}
                %
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
