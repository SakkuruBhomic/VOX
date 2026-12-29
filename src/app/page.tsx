"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Calendar,
  Clock,
  Compass,
  GraduationCap,
  LogOut,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  UtensilsCrossed,
} from "lucide-react";
import AttendanceDashboard from "@/components/AttendanceDashboard";
import CampusMapView from "@/components/CampusMapView";
import CanteenPanel from "@/components/CanteenPanel";
import ClubsPanel from "@/components/ClubsPanel";
import HierarchyModePanel from "@/components/HierarchyModePanel";
import LandingAuth, { type CollegeSummary } from "@/components/LandingAuth";
import TimetablePanel from "@/components/TimetablePanel";
import VoiceConsole from "@/components/VoiceConsole";
import type { AttendanceRecord, UserProfile } from "@/types/campus";

type ContextTab = "attendance" | "timetable" | "map" | "canteen" | "clubs";
type WorkspaceMode = "campus" | "ian";

function isHierarchyOfficial(role: UserProfile["role"]): boolean {
  return (
    role === "class_coordinator" ||
    role === "deputy_hod" ||
    role === "hod" ||
    role === "admin"
  );
}

export default function HomePage() {
  const [theme, setTheme] = useState<"dark" | "light">("light");
  const [colleges, setColleges] = useState<CollegeSummary[]>([]);
  const [selectedCollegeId, setSelectedCollegeId] = useState("viit");
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [attendance, setAttendance] = useState<AttendanceRecord | null>(null);
  const [booting, setBooting] = useState(true);
  const [refreshingAtt, setRefreshingAtt] = useState(false);
  const [activeTab, setActiveTab] = useState<ContextTab>("attendance");
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("campus");
  const [atClock, setAtClock] = useState<string>("");
  const [highlightedRoute, setHighlightedRoute] = useState<Record<string, unknown> | null>(null);
  const [clubsRefreshKey, setClubsRefreshKey] = useState(0);
  const [hierarchyRefreshKey, setHierarchyRefreshKey] = useState(0);

  useEffect(() => {
    const savedTheme = localStorage.getItem("vox_riso_theme") as "dark" | "light" | null;
    const initial = savedTheme || "light";
    setTheme(initial);
    document.documentElement.setAttribute("data-theme", initial);
  }, []);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("vox_riso_theme", next);
  }

  useEffect(() => {
    Promise.all([
      fetch("/api/colleges").then((r) => r.json()),
      fetch("/api/auth/session?includeData=1").then((r) => r.json()),
    ])
      .then(([colData, sessData]) => {
        setColleges(colData.colleges || []);
        if (colData.defaultCollegeId) setSelectedCollegeId(colData.defaultCollegeId);
        if (sessData.authenticated && sessData.profile) {
          setProfile(sessData.profile);
          setSelectedCollegeId(sessData.profile.collegeId);
          if (sessData.attendance) setAttendance(sessData.attendance);
          if (isHierarchyOfficial(sessData.profile.role)) {
            setWorkspaceMode("ian");
          } else {
            setWorkspaceMode("campus");
            if (sessData.profile.role === "canteen") setActiveTab("canteen");
            else if (sessData.profile.role === "club_leader") setActiveTab("clubs");
            else if (sessData.profile.role === "staff") setActiveTab("timetable");
            else setActiveTab("attendance");
          }
        }
      })
      .finally(() => setBooting(false));
  }, []);

  const refreshAttendance = useCallback(async () => {
    if (!profile || profile.role !== "student") return;
    setRefreshingAtt(true);
    try {
      const res = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rollNo: profile.id,
          collegeId: profile.collegeId,
          refresh: true,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setAttendance(data);
      }
    } finally {
      setRefreshingAtt(false);
    }
  }, [profile]);

  function handleAuthenticated(newProfile: UserProfile, initialAttendance?: AttendanceRecord | null) {
    setProfile(newProfile);
    setAttendance(initialAttendance || null);
    if (isHierarchyOfficial(newProfile.role)) {
      setWorkspaceMode("ian");
    } else {
      setWorkspaceMode("campus");
      if (newProfile.role === "canteen") setActiveTab("canteen");
      else if (newProfile.role === "club_leader") setActiveTab("clubs");
      else if (newProfile.role === "staff") setActiveTab("timetable");
      else setActiveTab("attendance");
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setProfile(null);
    setAttendance(null);
    setHighlightedRoute(null);
  }

  const activeCollege = colleges.find((c) => c.id === (profile?.collegeId || selectedCollegeId));

  return (
    <>
      <header className="cm-header">
        <div className="cm-header-inner">
          <div className="cm-brand">
            <div className="cm-logo" aria-hidden="true">
              <svg viewBox="0 0 36 36" width="28" height="28">
                <path
                  d="M9 29V16a9 9 0 0 1 18 0v13H9Z"
                  fill="#fcfaf3"
                  stroke="#3f2b6c"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                />
                <polygon points="8,11 18,6 28,11 18,15" fill="#fcfaf3" stroke="#3f2b6c" strokeWidth="2" strokeLinejoin="round" />
                <circle cx="14.5" cy="18.5" r="1.7" fill="#3f2b6c" />
                <circle cx="21.5" cy="18.5" r="1.7" fill="#3f2b6c" />
                <path d="M15 22.5c1.5 1.5 4.5 1.5 6 0" fill="none" stroke="#3f2b6c" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </div>
            <div>
              <div className="cm-brand-title">
                VOX{" "}
                <span style={{ color: "var(--accent)", fontWeight: 700 }}>
                  {activeCollege ? `• ${activeCollege.shortName}` : ""}
                </span>
              </div>
              <div className="cm-brand-sub">
                వోక్స్ • Bilingual Speech-to-Speech Assistant
              </div>
            </div>
          </div>

          <div className="cm-header-controls">
            {profile && (
              <>
                <span className="cm-pill teal">
                  {profile.role.toUpperCase()} • {profile.id}
                </span>

                {/* Optional Simulated Clock for testing Next Class / Free Period any time of day */}
                <div style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                  <Clock size={14} style={{ color: "var(--text-muted)" }} />
                  <select
                    aria-label="Timetable Clock Mode"
                    className="cm-select"
                    style={{ width: "auto", height: "34px", fontSize: "0.75rem", padding: "0 0.55rem" }}
                    value={atClock}
                    onChange={(e) => setAtClock(e.target.value)}
                  >
                    <option value="">Live Clock (IST)</option>
                    <option value="Tue 10:15">Demo: Tue 10:15 AM</option>
                    <option value="Mon 13:45">Demo: Mon 01:45 PM</option>
                    <option value="Thu 09:30">Demo: Thu 09:30 AM</option>
                  </select>
                </div>

                <button type="button" className="cm-btn" onClick={handleLogout}>
                  <LogOut size={14} /> Switch User
                </button>
              </>
            )}

            <button
              type="button"
              className="cm-btn"
              onClick={toggleTheme}
              aria-label="Toggle dark/light theme"
            >
              {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
            </button>
          </div>
        </div>
      </header>

      <main className="cm-container">
        {booting ? (
          <div className="cm-card" style={{ maxWidth: "460px", margin: "3rem auto", textAlign: "center" }}>
            Loading VOX…
          </div>
        ) : !profile ? (
          <LandingAuth
            colleges={colleges}
            selectedCollegeId={selectedCollegeId}
            onSelectCollege={setSelectedCollegeId}
            onAuthenticated={handleAuthenticated}
          />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            {/* Logged-in User Context Strip */}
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
              <div>
                <div style={{ fontSize: "1.02rem", fontWeight: 800 }}>{profile.name}</div>
                <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                  {profile.role === "student" &&
                    `${profile.department || "CSE"} • Year ${profile.year || 1} • Section ${profile.section} • ${profile.semester || ""}`}
                  {profile.role === "staff" &&
                    `Faculty (${profile.department || ""}) • Sections: ${(profile.sections || []).join(", ")} • Subjects: ${(profile.subjects || []).join(", ")}`}
                  {profile.role === "canteen" &&
                    `Canteen Manager • ${profile.canteenName}`}
                  {profile.role === "club_leader" &&
                    `Club Leader (${profile.department || "Campus"}) • ${profile.clubName}`}
                  {isHierarchyOfficial(profile.role) &&
                    `${profile.title || profile.role.toUpperCase()} • ${profile.department || "Campus"} • IAN Hierarchy Desk`}
                </div>
              </div>

              {/* Workspace Mode Switcher: Campus Voice Mode vs IAN Hierarchy Workflow Mode */}
              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                <div
                  role="group"
                  aria-label="Workspace Mode"
                  style={{
                    display: "inline-flex",
                    padding: "3px",
                    borderRadius: "10px",
                    background: "var(--bg)",
                    border: "1px solid var(--border)",
                    gap: "3px",
                  }}
                >
                  <button
                    type="button"
                    className={`cm-btn ${workspaceMode === "campus" ? "cm-btn-primary" : ""}`}
                    style={{ height: "32px", fontSize: "0.76rem", border: "none", boxShadow: "none" }}
                    onClick={() => setWorkspaceMode("campus")}
                  >
                    <Sparkles size={13} /> Campus Mode
                  </button>
                  <button
                    type="button"
                    className={`cm-btn ${workspaceMode === "ian" ? "cm-btn-teal" : ""}`}
                    style={{ height: "32px", fontSize: "0.76rem", border: "none", boxShadow: "none" }}
                    onClick={() => setWorkspaceMode("ian")}
                  >
                    <ShieldCheck size={13} /> IAN Hierarchy Mode
                  </button>
                </div>
                <span className="cm-pill mono">Session Active ({profile.collegeId.toUpperCase()})</span>
              </div>
            </div>

            <div className="workspace-grid">
              {/* Left: Voice Assistant Console */}
              <VoiceConsole
                profile={profile}
                atClock={atClock}
                workspaceMode={workspaceMode}
                onRouteHighlight={(route) => {
                  setHighlightedRoute(route);
                  setWorkspaceMode("campus");
                  setActiveTab("map");
                }}
                onAttendanceSynced={() => {}}
                onClubsUpdated={() => {
                  setClubsRefreshKey((k) => k + 1);
                  setWorkspaceMode("campus");
                  setActiveTab("clubs");
                }}
                onHierarchyUpdated={() => {
                  setHierarchyRefreshKey((k) => k + 1);
                  setWorkspaceMode("ian");
                }}
              />

              {/* Right: Mode Workspace (Campus Mode vs IAN Hierarchy Mode) */}
              <div className="cm-card">
                {workspaceMode === "ian" ? (
                  <HierarchyModePanel key={hierarchyRefreshKey} profile={profile} />
                ) : (
                  <>
                <div className="module-tabs">
                  {profile.role === "student" && (
                    <button
                      type="button"
                      className={`module-tab ${activeTab === "attendance" ? "active" : ""}`}
                      onClick={() => setActiveTab("attendance")}
                    >
                      <GraduationCap size={14} /> Attendance
                    </button>
                  )}
                  {profile.role !== "canteen" && profile.role !== "club_leader" && (
                    <button
                      type="button"
                      className={`module-tab ${activeTab === "timetable" ? "active" : ""}`}
                      onClick={() => setActiveTab("timetable")}
                    >
                      <Calendar size={14} /> Timetable
                    </button>
                  )}
                  <button
                    type="button"
                    className={`module-tab ${activeTab === "clubs" ? "active" : ""}`}
                    onClick={() => setActiveTab("clubs")}
                  >
                    <Users size={14} /> Clubs
                  </button>
                  <button
                    type="button"
                    className={`module-tab ${activeTab === "map" ? "active" : ""}`}
                    onClick={() => setActiveTab("map")}
                  >
                    <Compass size={14} /> Campus Map
                  </button>
                  <button
                    type="button"
                    className={`module-tab ${activeTab === "canteen" ? "active" : ""}`}
                    onClick={() => setActiveTab("canteen")}
                  >
                    <UtensilsCrossed size={14} /> Canteen
                  </button>
                </div>

                {activeTab === "attendance" && profile.role === "student" && (
                  attendance ? (
                    <AttendanceDashboard
                      record={attendance}
                      onRefresh={refreshAttendance}
                      refreshing={refreshingAtt}
                    />
                  ) : (
                    <div className="cm-card-sm">
                      <button type="button" className="cm-btn cm-btn-primary" onClick={refreshAttendance}>
                        Load Live Attendance
                      </button>
                    </div>
                  )
                )}

                {activeTab === "timetable" && (
                  <TimetablePanel profile={profile} atClock={atClock} />
                )}

                {activeTab === "map" && (
                  <CampusMapView
                    collegeId={profile.collegeId}
                    highlightedRoute={highlightedRoute as never}
                  />
                )}

                {activeTab === "canteen" && <CanteenPanel profile={profile} />}

                {activeTab === "clubs" && (
                  <ClubsPanel
                    key={clubsRefreshKey}
                    profile={profile}
                    onNavigateRoom={async (nodeId) => {
                      const res = await fetch("/api/navigation", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          collegeId: profile.collegeId,
                          from: "main-gate",
                          to: nodeId,
                        }),
                      });
                      const data = await res.json();
                      if (data.route) {
                        setHighlightedRoute(data.route);
                      }
                      setActiveTab("map");
                    }}
                  />
                )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
