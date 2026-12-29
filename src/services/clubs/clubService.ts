import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getCollegeConfig } from "@/config";
import type { CampusClub } from "@/types/campus";

interface ClubRuntimeStore {
  byCollege: Record<string, CampusClub[]>;
}

const memoryStore = new Map<string, CampusClub[]>();

function getStoreFilePath(): string {
  const localDir = path.join(process.cwd(), "data");
  try {
    fs.mkdirSync(localDir, { recursive: true });
    fs.accessSync(localDir, fs.constants.W_OK);
    return path.join(localDir, "clubs-runtime.json");
  } catch {
    return path.join(os.tmpdir(), "vox-clubs-runtime.json");
  }
}

function loadPersistedStore(): ClubRuntimeStore {
  try {
    const file = getStoreFilePath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as ClubRuntimeStore;
      if (parsed && typeof parsed === "object" && parsed.byCollege) {
        return parsed;
      }
    }
  } catch {
    // Fallback to config seeds
  }
  return { byCollege: {} };
}

function savePersistedStore(collegeId: string, clubs: CampusClub[]) {
  try {
    const file = getStoreFilePath();
    const store = loadPersistedStore();
    store.byCollege[collegeId] = clubs;
    fs.writeFileSync(file, JSON.stringify(store, null, 2), "utf8");
  } catch {
    // Serverless read-only fallback remains in memoryStore
  }
}

function ensureCollegeClubs(collegeId: string): CampusClub[] {
  if (memoryStore.has(collegeId)) {
    return memoryStore.get(collegeId)!;
  }

  const persisted = loadPersistedStore();
  if (Array.isArray(persisted.byCollege[collegeId]) && persisted.byCollege[collegeId].length > 0) {
    memoryStore.set(collegeId, persisted.byCollege[collegeId]);
    return persisted.byCollege[collegeId];
  }

  const config = getCollegeConfig(collegeId);
  const now = new Date().toISOString();
  const seeded: CampusClub[] = (config.clubs || []).map((c) => ({
    ...c,
    collegeId: config.id,
    updatedAt: now,
  }));

  memoryStore.set(collegeId, seeded);
  return seeded;
}

export function listClubs(collegeId: string): CampusClub[] {
  return [...ensureCollegeClubs(collegeId)];
}

export function getClubById(collegeId: string, clubId: string): CampusClub | null {
  const clubs = ensureCollegeClubs(collegeId);
  return clubs.find((c) => c.id.toLowerCase() === clubId.trim().toLowerCase()) || null;
}

export function findClubByQuery(collegeId: string, rawQuery: string): CampusClub | null {
  const q = String(rawQuery || "")
    .trim()
    .toLowerCase()
    .replace(/[.,?!'"()]/g, " ")
    .replace(/\s+/g, " ");
  if (!q) return null;

  const clubs = ensureCollegeClubs(collegeId);
  let best: CampusClub | null = null;
  let bestScore = 0;

  for (const club of clubs) {
    const terms = [club.id, club.name, club.teName, club.category, ...(club.aliases || [])]
      .filter((t) => t && t.length >= 2)
      .sort((a, b) => b.length - a.length);

    for (const term of terms) {
      const lower = term.toLowerCase();
      if (q === lower) return club;
      const isAscii = /^[a-z0-9\s\-&]+$/i.test(lower);
      const re = isAscii
        ? new RegExp(`(^|\\b)${lower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|\\b)`, "i")
        : new RegExp(lower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

      if (re.test(q) && lower.length > bestScore) {
        bestScore = lower.length;
        best = club;
      }
    }
  }

  return best;
}

export function updateClubProfile(
  collegeId: string,
  clubId: string,
  input: {
    name?: string;
    category?: string;
    meetingDay?: string;
    meetingTime?: string;
    room?: string;
    nodeId?: string;
    pitchEn?: string;
    pitchTe?: string;
    highlights?: string[];
    joinOpen?: boolean;
    fromVoice?: boolean;
  }
): CampusClub {
  const clubs = ensureCollegeClubs(collegeId);
  const idx = clubs.findIndex((c) => c.id.toLowerCase() === clubId.trim().toLowerCase());
  if (idx < 0) {
    throw new Error(`Club "${clubId}" not found.`);
  }

  const prev = clubs[idx];
  const now = new Date().toISOString();
  const pitchEnClean = input.pitchEn !== undefined ? input.pitchEn.trim() : prev.pitchEn;
  const pitchTeClean = input.pitchTe !== undefined ? input.pitchTe.trim() : prev.pitchTe;

  const updated: CampusClub = {
    ...prev,
    name: input.name?.trim() || prev.name,
    category: input.category?.trim() || prev.category,
    meetingDay: input.meetingDay?.trim() || prev.meetingDay,
    meetingTime: input.meetingTime?.trim() || prev.meetingTime,
    room: input.room?.trim() || prev.room,
    nodeId: input.nodeId !== undefined ? input.nodeId : prev.nodeId,
    pitchEn: pitchEnClean || prev.pitchEn,
    pitchTe: pitchTeClean || prev.pitchTe,
    highlights: Array.isArray(input.highlights) ? input.highlights : prev.highlights,
    joinOpen: input.joinOpen !== undefined ? Boolean(input.joinOpen) : prev.joinOpen,
    updatedAt: now,
    voiceNoteUpdatedAt: input.fromVoice ? now : prev.voiceNoteUpdatedAt,
  };

  clubs[idx] = updated;
  memoryStore.set(collegeId, clubs);
  savePersistedStore(collegeId, clubs);
  return updated;
}
