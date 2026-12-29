export type HierarchyOfficialRole =
  | "class_coordinator"
  | "deputy_hod"
  | "hod"
  | "admin";

export type UserRole =
  | "student"
  | "staff"
  | "canteen"
  | "club_leader"
  | HierarchyOfficialRole;

export type SupportedLanguage = "te-IN" | "en-IN";
export type LanguageStyle = "te" | "en" | "tenglish";

export interface UserProfile {
  role: UserRole;
  collegeId: string;
  id: string; // rollNo for student, staffId for staff/canteen/club_leader/officials
  name: string;
  department?: string;
  title?: string;
  year?: number;
  semester?: string;
  section?: string;
  sections?: string[];
  subjects?: string[];
  canteenId?: string;
  canteenName?: string;
  clubId?: string;
  clubName?: string;
}

export interface PeriodTiming {
  period: number;
  startTime: string; // "HH:MM" 24h
  endTime: string;   // "HH:MM" 24h
  label: string;
}

export interface CampusNode {
  id: string;
  name: string;
  teName: string;
  aliases: string[];
  category:
    | "gate"
    | "academic"
    | "facility"
    | "canteen"
    | "sports"
    | "admin"
    | "lecture"
    | "lab"
    | "staff"
    | "toilet"
    | "lift"
    | "stairs"
    | "center";
  floor?: number; // 0 = outdoor/ground, 2 = 2nd floor, 3 = 3rd floor, 4 = 4th floor
  wing?: string;
  roomCode?: string;
  floorInfo?: string;
  coords: { x: number; y: number };
}

export interface FloorRoomShape {
  nodeId: string;
  roomCode: string;
  label: string;
  wing: string;
  category: CampusNode["category"];
  color: string;
  type: "polygon" | "path";
  points?: string; // SVG polygon points on 900x620 viewBox
  d?: string;      // SVG path d
  labelX: number;
  labelY: number;
  labelRotate?: number;
  subLabels?: Array<{ text: string; x: number; y: number; rotate?: number }>;
}

export interface FloorPlanConfig {
  floor: number; // 2, 3, 4
  title: string; // e.g. "SECOND FLOOR PLAN"
  shortTitle: string; // e.g. "2nd Floor"
  liftNodeId: string;
  stairsNodeIds: string[];
  rooms: FloorRoomShape[];
  corridorSegments: Array<{ x1: number; y1: number; x2: number; y2: number }>;
}

export interface CampusEdge {
  from: string;
  to: string;
  distanceMeters: number;
  walkSeconds: number;
  instructionEn: string;
  instructionTe: string;
  reverseInstructionEn?: string;
  reverseInstructionTe?: string;
}

export interface TimetableSlot {
  day: "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat";
  period: number;
  sectionId: string;
  subject: string;
  subjectFullName: string;
  facultyId: string;
  faculty: string;
  room: string;
  building: string;
  nodeId: string;
}

export interface StaffAccountConfig {
  id: string;
  password: string;
  role: "staff" | "canteen" | "club_leader" | HierarchyOfficialRole;
  name: string;
  department?: string;
  title?: string;
  subjects?: string[];
  sections?: string[];
  canteenId?: string;
  canteenName?: string;
  clubId?: string;
  clubName?: string;
}

export type AcademicRequestStatus =
  | "Submitted"
  | "Waiting for Deputy HOD"
  | "HOD Review"
  | "Approved"
  | "Changes Requested"
  | "Rejected";

export type HierarchyDecisionType = "approve" | "forward" | "changes" | "reject";

export interface RequestCommentItem {
  author: string;
  role: string;
  text: string;
  timestamp: string;
}

export interface RequestTimelineItem {
  label: string;
  timestamp: string;
  completed: boolean;
}

export interface RequestAuditEntry {
  actor: string;
  role: string;
  action: "Submitted" | "Approved" | "Forwarded" | "Changes Requested" | "Rejected" | "Resubmitted";
  remark?: string;
  timestamp: string;
}

export interface AcademicRequest {
  id: string;
  collegeId: string;
  title: string;
  studentName: string;
  studentRollNo: string;
  studentDepartment: string;
  studentSection?: string;
  submitterRole: "student" | "club_leader";
  category: string;
  description: string;
  aiSummary: string;
  generatedLetter: string;
  status: AcademicRequestStatus;
  currentStageIndex: number; // Index into workflow[]
  workflow: string[]; // e.g., ["Student", "Class Coordinator", "Deputy HOD", "HOD"]
  urgency: "Low" | "Medium" | "High" | "Urgent";
  extractedData?: Record<string, string | undefined>;
  assignedCoordinatorId?: string;
  assignedCoordinatorName?: string;
  assignedDeputyHODId?: string;
  assignedDeputyHODName?: string;
  assignedHODId?: string;
  assignedHODName?: string;
  comments: RequestCommentItem[];
  timeline: RequestTimelineItem[];
  auditLog: RequestAuditEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface HierarchyWorkflowTemplate {
  id: string;
  name: string;
  description?: string;
  steps: string[];
}

export interface SectionHierarchyRouting {
  coordinatorId: string;
  coordinatorName: string;
  deputyHODId: string;
  deputyHODName: string;
  hodId: string;
  hodName: string;
}

export interface CampusClub {
  id: string;
  collegeId: string;
  name: string;
  teName: string;
  aliases?: string[];
  category: string;
  leaderId: string;
  leaderName: string;
  facultyAdvisor?: string;
  meetingDay: string;
  meetingTime: string;
  room: string;
  nodeId?: string;
  pitchEn: string;
  pitchTe: string;
  highlights?: string[];
  joinOpen: boolean;
  updatedAt: string;
  voiceNoteUpdatedAt?: string;
}

export interface CanteenDefinition {
  id: string;
  name: string;
  teName: string;
  nodeId: string;
}

export interface CanteenMenuItem {
  id: string;
  collegeId: string;
  canteenId: string;
  canteenName: string;
  itemName: string;
  aliases?: string[];
  price: number;
  available: boolean;
  category?: string;
  updatedAt: string;
}

export interface CollegeConfig {
  id: string;
  name: string;
  shortName: string;
  location: string;
  defaultLanguage: SupportedLanguage;
  portal: {
    adapter: "webpros-staff-ajax" | "webpros-student-login" | "mock";
    baseUrl?: string;
    aesKey?: string;
    envCredentialPrefix?: string;
    initialProfileAshx?: string;
    initialTimetableAshx?: string;
    requiresStudentPassword?: boolean;
  };
  attendance: {
    safeThreshold: number;
    warningThreshold: number;
    rollFormatRegex: string;
    rollExample: string;
    defaultPeriodsPerDay: number;
    periodsByPrefix: Record<string, number>;
    branchCodeMap: Record<string, { department: string; defaultSection: string }>;
    holidays: string[]; // ISO YYYY-MM-DD
    subjectAliases: Record<string, string[]>;
  };
  periodTimings: PeriodTiming[];
  campusGraph: {
    nodes: CampusNode[];
    edges: CampusEdge[];
    floorPlans?: FloorPlanConfig[];
  };
  timetable: {
    defaultSection: string;
    slots: TimetableSlot[];
  };
  staffAccounts: StaffAccountConfig[];
  clubs?: Array<Omit<CampusClub, "collegeId" | "updatedAt">>;
  hierarchy?: {
    workflows: HierarchyWorkflowTemplate[];
    officialRouting?: {
      bySection?: Record<string, SectionHierarchyRouting>;
      defaultChain: SectionHierarchyRouting;
    };
    seedRequests?: Array<Omit<AcademicRequest, "collegeId">>;
  };
  canteens: CanteenDefinition[];
  seedCanteenMenu: Array<{
    id: string;
    canteenId: string;
    itemName: string;
    aliases?: string[];
    price: number;
    available: boolean;
    category?: string;
  }>;
  demoCredentials: {
    studentRoll: string;
    staffId: string;
    staffPassword: string;
    canteenAccounts: Array<{ id: string; password: string; label: string }>;
    clubAccounts?: Array<{ id: string; password: string; label: string }>;
    hierarchyAccounts?: Array<{ id: string; password: string; label: string; role: HierarchyOfficialRole }>;
  };
}

export interface SubjectAttendance {
  name: string;
  attended: number;
  total: number;
  percentage: number;
  canSkip: number;
  mustAttend: number;
  status: "safe" | "warning" | "critical";
}

export interface DaywiseEntry {
  slNo: number;
  date: string; // DD/MM/YYYY
  day: string;
  periods: string[]; // "P" | "A" | "-"
  presentCount: number;
  absentCount: number;
  unmarkedCount: number;
}

export interface AttendanceRecord {
  collegeId: string;
  rollNo: string;
  studentName: string;
  course: string | null;
  semester: string | null;
  branch: string | null;
  overall: {
    attended: number;
    total: number;
    percentage: number;
  };
  subjects: SubjectAttendance[];
  lowSubjects: SubjectAttendance[];
  periodsPerDay: number;
  safeSkip: {
    isSafe: boolean;
    count: number;
    days: number;
    remainderPeriods: number;
  };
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
  cached: boolean;
  fetchedAt: string;
  responseTimeMs: number;
}
