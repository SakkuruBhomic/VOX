import type { CollegeConfig } from "@/types/campus";
import viitConfig from "../../config/colleges/viit.json";
import viitFloors from "../../config/colleges/viit-floors.json";
import nsritDemoConfig from "../../config/colleges/nsrit-demo.json";

const rawViit = viitConfig as unknown as CollegeConfig;
const rawNsrit = nsritDemoConfig as unknown as CollegeConfig;

const mergedViitConfig: CollegeConfig = {
  ...rawViit,
  campusGraph: {
    nodes: [
      ...rawViit.campusGraph.nodes,
      ...(viitFloors.nodes as unknown as CollegeConfig["campusGraph"]["nodes"]),
    ],
    edges: [
      ...rawViit.campusGraph.edges,
      ...(viitFloors.edges as unknown as CollegeConfig["campusGraph"]["edges"]),
    ],
    floorPlans: viitFloors.floorPlans as unknown as CollegeConfig["campusGraph"]["floorPlans"],
  },
};

const COLLEGE_REGISTRY: Record<string, CollegeConfig> = {
  viit: mergedViitConfig,
  "nsrit-demo": rawNsrit,
};

export function getDefaultCollegeId(): string {
  const configured = (process.env.NEXT_PUBLIC_COLLEGE_ID || "viit").trim().toLowerCase();
  return COLLEGE_REGISTRY[configured] ? configured : "viit";
}

export function getCollegeConfig(collegeId?: string | null): CollegeConfig {
  const key = (collegeId || getDefaultCollegeId()).trim().toLowerCase();
  const cfg = COLLEGE_REGISTRY[key];
  if (!cfg) {
    throw new Error(`Unknown college configuration: "${key}"`);
  }
  return cfg;
}

export function listCollegeSummaries() {
  return Object.values(COLLEGE_REGISTRY).map((cfg) => ({
    id: cfg.id,
    name: cfg.name,
    shortName: cfg.shortName,
    location: cfg.location,
    rollExample: cfg.attendance.rollExample,
    rollFormatRegex: cfg.attendance.rollFormatRegex,
    requiresStudentPassword: Boolean(cfg.portal.requiresStudentPassword),
    demoCredentials: cfg.demoCredentials,
    canteens: cfg.canteens,
  }));
}
