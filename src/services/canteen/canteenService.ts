import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getCollegeConfig } from "@/config";
import type { CanteenDefinition, CanteenMenuItem } from "@/types/campus";

interface RuntimeStore {
  byCollege: Record<string, CanteenMenuItem[]>;
}

const memoryStore = new Map<string, CanteenMenuItem[]>();

function getStoreFilePath(): string {
  const localDir = path.join(process.cwd(), "data");
  try {
    fs.mkdirSync(localDir, { recursive: true });
    fs.accessSync(localDir, fs.constants.W_OK);
    return path.join(localDir, "canteen-runtime.json");
  } catch {
    return path.join(os.tmpdir(), "vox-canteen-runtime.json");
  }
}

function loadPersistedStore(): RuntimeStore {
  try {
    const file = getStoreFilePath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as RuntimeStore;
      if (parsed && typeof parsed === "object" && parsed.byCollege) {
        return parsed;
      }
    }
  } catch {
    // Ignore corrupt runtime file and re-seed from config
  }
  return { byCollege: {} };
}

function savePersistedStore(collegeId: string, items: CanteenMenuItem[]) {
  try {
    const file = getStoreFilePath();
    const store = loadPersistedStore();
    store.byCollege[collegeId] = items;
    fs.writeFileSync(file, JSON.stringify(store, null, 2), "utf8");
  } catch {
    // Serverless read-only fallback stays in memoryStore
  }
}

function ensureCollegeMenu(collegeId: string): CanteenMenuItem[] {
  if (memoryStore.has(collegeId)) {
    return memoryStore.get(collegeId)!;
  }

  const persisted = loadPersistedStore();
  if (Array.isArray(persisted.byCollege[collegeId]) && persisted.byCollege[collegeId].length > 0) {
    memoryStore.set(collegeId, persisted.byCollege[collegeId]);
    return persisted.byCollege[collegeId];
  }

  const config = getCollegeConfig(collegeId);
  const canteenNameById = new Map(config.canteens.map((c) => [c.id, c.name]));
  const seeded: CanteenMenuItem[] = config.seedCanteenMenu.map((item) => ({
    id: item.id,
    collegeId: config.id,
    canteenId: item.canteenId,
    canteenName: canteenNameById.get(item.canteenId) || item.canteenId,
    itemName: item.itemName,
    aliases: item.aliases || [],
    price: item.price,
    available: item.available,
    category: item.category || "General",
    updatedAt: new Date().toISOString(),
  }));

  memoryStore.set(collegeId, seeded);
  return seeded;
}

export function getCanteens(collegeId: string): CanteenDefinition[] {
  return getCollegeConfig(collegeId).canteens;
}

export function listMenuItems(collegeId: string, canteenId?: string): CanteenMenuItem[] {
  const all = ensureCollegeMenu(collegeId);
  if (!canteenId) return [...all];
  return all.filter((item) => item.canteenId === canteenId);
}

export function upsertMenuItem(
  collegeId: string,
  canteenId: string,
  input: {
    id?: string;
    itemName: string;
    price: number;
    available?: boolean;
    category?: string;
    aliases?: string[];
  }
): CanteenMenuItem {
  const config = getCollegeConfig(collegeId);
  const canteen = config.canteens.find((c) => c.id === canteenId);
  if (!canteen) {
    throw new Error(`Unknown canteen "${canteenId}" for ${config.shortName}`);
  }

  const itemName = String(input.itemName || "").trim();
  const price = Number(input.price);
  if (!itemName) throw new Error("Item name is required.");
  if (!Number.isFinite(price) || price <= 0) throw new Error("Price must be greater than 0.");

  const items = ensureCollegeMenu(collegeId);
  const existingIdx = items.findIndex(
    (item) =>
      item.canteenId === canteenId &&
      ((input.id && item.id === input.id) ||
        item.itemName.toLowerCase() === itemName.toLowerCase())
  );

  const now = new Date().toISOString();
  if (existingIdx >= 0) {
    const prev = items[existingIdx];
    const updated: CanteenMenuItem = {
      ...prev,
      itemName,
      price,
      available: input.available !== undefined ? Boolean(input.available) : prev.available,
      category: input.category || prev.category || "General",
      aliases: input.aliases && input.aliases.length > 0 ? input.aliases : prev.aliases,
      updatedAt: now,
    };
    items[existingIdx] = updated;
    savePersistedStore(collegeId, items);
    return updated;
  }

  const slug = itemName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  const created: CanteenMenuItem = {
    id: input.id || `${canteenId}-${slug}-${Date.now().toString(36)}`,
    collegeId: config.id,
    canteenId,
    canteenName: canteen.name,
    itemName,
    aliases: input.aliases && input.aliases.length > 0 ? input.aliases : [itemName.toLowerCase()],
    price,
    available: input.available !== undefined ? Boolean(input.available) : true,
    category: input.category || "General",
    updatedAt: now,
  };

  items.push(created);
  savePersistedStore(collegeId, items);
  return created;
}

export function deleteMenuItem(collegeId: string, canteenId: string, itemId: string): boolean {
  const items = ensureCollegeMenu(collegeId);
  const idx = items.findIndex((i) => i.canteenId === canteenId && i.id === itemId);
  if (idx === -1) return false;
  items.splice(idx, 1);
  savePersistedStore(collegeId, items);
  return true;
}

export interface CanteenPriceComparison {
  query: string;
  found: boolean;
  matches: CanteenMenuItem[];
  cheapestItem: CanteenMenuItem | null;
  mostExpensiveItem: CanteenMenuItem | null;
  priceDifference: number;
  allSamePrice: boolean;
}

export function queryItemPrice(collegeId: string, rawQuery: string): CanteenPriceComparison {
  const q = String(rawQuery || "").trim().toLowerCase();
  const items = ensureCollegeMenu(collegeId).filter((i) => i.available);
  if (!q) {
    return {
      query: rawQuery,
      found: false,
      matches: [],
      cheapestItem: null,
      mostExpensiveItem: null,
      priceDifference: 0,
      allSamePrice: false,
    };
  }

  const scored: Array<{ item: CanteenMenuItem; score: number }> = [];
  for (const item of items) {
    const terms = [item.itemName.toLowerCase(), ...(item.aliases || []).map((a) => a.toLowerCase())];
    let best = 0;
    for (const term of terms) {
      if (term === q) best = Math.max(best, 100);
      else if (term.includes(q)) best = Math.max(best, 70 + q.length);
      else if (q.includes(term) && term.length >= 3) best = Math.max(best, 60 + term.length);
      else {
        const qWords = q.split(/\s+/).filter((w) => w.length >= 3);
        const hits = qWords.filter((w) => term.includes(w)).length;
        if (hits > 0) best = Math.max(best, hits * 35);
      }
    }
    if (best > 0) scored.push({ item, score: best });
  }

  if (scored.length === 0) {
    return {
      query: rawQuery,
      found: false,
      matches: [],
      cheapestItem: null,
      mostExpensiveItem: null,
      priceDifference: 0,
      allSamePrice: false,
    };
  }

  // Keep best match per canteen (or all closely matching items if multiple variants like Chicken/Veg Biryani)
  const sorted = scored.sort((a, b) => b.score - a.score || a.item.price - b.item.price);
  const topScore = sorted[0].score;
  const threshold = topScore >= 95 ? 70 : 35;
  const filtered = sorted.filter((s) => s.score >= threshold).map((s) => s.item);

  // Deduplicate by canteen+item id, sorted cheapest first
  const matches = filtered.sort((a, b) => a.price - b.price);
  const cheapestItem = matches[0];
  const mostExpensiveItem = matches[matches.length - 1];
  const priceDifference = mostExpensiveItem.price - cheapestItem.price;
  const allSamePrice = matches.length > 1 && priceDifference === 0;

  return {
    query: rawQuery,
    found: true,
    matches,
    cheapestItem,
    mostExpensiveItem,
    priceDifference,
    allSamePrice,
  };
}
