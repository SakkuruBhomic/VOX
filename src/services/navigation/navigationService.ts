import { getCollegeConfig } from "@/config";
import { getNextClass } from "@/services/timetable/mockTimetable";
import type { CampusNode, UserProfile } from "@/types/campus";

export interface RouteStep {
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  distanceMeters: number;
  walkSeconds: number;
  instructionEn: string;
  instructionTe: string;
}

export interface NavigationRoute {
  found: boolean;
  fromNode: CampusNode | null;
  toNode: CampusNode | null;
  totalMeters: number;
  totalSeconds: number;
  totalMinutes: number;
  sameLocation: boolean;
  pathNodeIds: string[];
  steps: RouteStep[];
  error?: string;
}

export interface NextClassNavigationResult {
  nextClass: Awaited<ReturnType<typeof getNextClass>>;
  route: NavigationRoute | null;
}

export function getCampusGraph(collegeId: string) {
  const config = getCollegeConfig(collegeId);
  return config.campusGraph;
}

export function resolveLocation(collegeId: string, rawQuery: string): CampusNode | null {
  const q = String(rawQuery || "")
    .trim()
    .toLowerCase()
    .replace(/[.,?!'"()]/g, " ")
    .replace(/\s+/g, " ");
  if (!q) return null;
  const qCompact = q.replace(/[^a-z0-9]/g, "");

  const { nodes } = getCollegeConfig(collegeId).campusGraph;

  // 0. Exact roomCode match (e.g. "A-23", "a23", "AB-04", "ab04", "G-02", "g02")
  if (qCompact.length >= 2) {
    for (const node of nodes) {
      if (node.roomCode) {
        const rcClean = node.roomCode.replace(/\s*\(.*?\)/g, "").replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
        if (rcClean === qCompact) return node;
      }
    }
  }

  // 1. Exact ID or exact name/alias match
  for (const node of nodes) {
    if (node.id.toLowerCase() === q) return node;
    if (node.name.toLowerCase() === q || node.teName.toLowerCase() === q) return node;
    if (node.aliases.some((a) => a.toLowerCase() === q || (qCompact.length >= 3 && a.replace(/[^a-z0-9]/gi, "").toLowerCase() === qCompact))) {
      return node;
    }
  }

  // 2. Substring / longest alias match
  let bestNode: CampusNode | null = null;
  let bestScore = 0;
  for (const node of nodes) {
    const candidates = [node.id, node.name, node.teName, ...node.aliases];
    for (const c of candidates) {
      const lower = c.toLowerCase();
      if (q.includes(lower) || lower.includes(q)) {
        const score = Math.min(q.length, lower.length) + (q.includes(lower) ? 10 : 0);
        if (score > bestScore) {
          bestScore = score;
          bestNode = node;
        }
      }
    }
  }
  if (bestNode) return bestNode;

  // 3. Token overlap match
  const qTokens = q.split(" ").filter((t) => t.length >= 2);
  for (const node of nodes) {
    const haystack = [node.id, node.name, node.teName, ...node.aliases].join(" ").toLowerCase();
    let hits = 0;
    for (const tok of qTokens) {
      if (haystack.includes(tok)) hits++;
    }
    if (hits > bestScore) {
      bestScore = hits;
      bestNode = node;
    }
  }

  return bestScore > 0 ? bestNode : null;
}

export function findShortestPath(
  collegeId: string,
  fromQuery: string,
  toQuery: string
): NavigationRoute {
  const config = getCollegeConfig(collegeId);
  const { nodes, edges } = config.campusGraph;

  const fromNode = resolveLocation(collegeId, fromQuery);
  const toNode = resolveLocation(collegeId, toQuery);

  if (!fromNode || !toNode) {
    return {
      found: false,
      fromNode,
      toNode,
      totalMeters: 0,
      totalSeconds: 0,
      totalMinutes: 0,
      sameLocation: false,
      pathNodeIds: [],
      steps: [],
      error: !fromNode
        ? `Could not find starting location "${fromQuery}".`
        : `Could not find destination "${toQuery}".`,
    };
  }

  if (fromNode.id === toNode.id) {
    return {
      found: true,
      fromNode,
      toNode,
      totalMeters: 0,
      totalSeconds: 0,
      totalMinutes: 0,
      sameLocation: true,
      pathNodeIds: [fromNode.id],
      steps: [],
    };
  }

  // Build bidirectional adjacency list
  const nodeMap = new Map<string, CampusNode>(nodes.map((n) => [n.id, n]));
  const adj = new Map<
    string,
    Array<{
      neighborId: string;
      distanceMeters: number;
      walkSeconds: number;
      instructionEn: string;
      instructionTe: string;
    }>
  >();

  for (const n of nodes) adj.set(n.id, []);
  for (const e of edges) {
    adj.get(e.from)?.push({
      neighborId: e.to,
      distanceMeters: e.distanceMeters,
      walkSeconds: e.walkSeconds,
      instructionEn: e.instructionEn,
      instructionTe: e.instructionTe,
    });
    const toName = nodeMap.get(e.to)?.name || e.to;
    const fromName = nodeMap.get(e.from)?.name || e.from;
    const fromTe = nodeMap.get(e.from)?.teName || fromName;
    adj.get(e.to)?.push({
      neighborId: e.from,
      distanceMeters: e.distanceMeters,
      walkSeconds: e.walkSeconds,
      instructionEn:
        e.reverseInstructionEn ||
        `Walk from ${toName} to ${fromName}.`,
      instructionTe:
        e.reverseInstructionTe ||
        `${toName} నుండి ${fromTe} కి వెళ్ళండి.`,
    });
  }

  // Dijkstra by walkSeconds
  const dist = new Map<string, number>();
  const prev = new Map<string, { nodeId: string; step: RouteStep } | null>();
  const unvisited = new Set<string>(nodes.map((n) => n.id));

  for (const n of nodes) {
    dist.set(n.id, n.id === fromNode.id ? 0 : Infinity);
    prev.set(n.id, null);
  }

  while (unvisited.size > 0) {
    let currId: string | null = null;
    let minVal = Infinity;
    for (const id of unvisited) {
      const d = dist.get(id) ?? Infinity;
      if (d < minVal) {
        minVal = d;
        currId = id;
      }
    }
    if (!currId || minVal === Infinity || currId === toNode.id) break;
    unvisited.delete(currId);

    const currNode = nodeMap.get(currId)!;
    for (const edge of adj.get(currId) || []) {
      if (!unvisited.has(edge.neighborId)) continue;
      const alt = minVal + edge.walkSeconds;
      if (alt < (dist.get(edge.neighborId) ?? Infinity)) {
        dist.set(edge.neighborId, alt);
        const targetNode = nodeMap.get(edge.neighborId)!;
        prev.set(edge.neighborId, {
          nodeId: currId,
          step: {
            fromId: currId,
            fromName: currNode.name,
            toId: edge.neighborId,
            toName: targetNode.name,
            distanceMeters: edge.distanceMeters,
            walkSeconds: edge.walkSeconds,
            instructionEn: edge.instructionEn,
            instructionTe: edge.instructionTe,
          },
        });
      }
    }
  }

  if ((dist.get(toNode.id) ?? Infinity) === Infinity) {
    return {
      found: false,
      fromNode,
      toNode,
      totalMeters: 0,
      totalSeconds: 0,
      totalMinutes: 0,
      sameLocation: false,
      pathNodeIds: [],
      steps: [],
      error: `No walking path found between ${fromNode.name} and ${toNode.name}.`,
    };
  }

  const rawSteps: RouteStep[] = [];
  const pathNodeIds: string[] = [toNode.id];
  let trace = toNode.id;
  while (prev.get(trace)) {
    const hop = prev.get(trace)!;
    rawSteps.unshift(hop.step);
    pathNodeIds.unshift(hop.nodeId);
    trace = hop.nodeId;
  }

  const steps = simplifyRouteSteps(rawSteps, nodeMap);
  const totalMeters = rawSteps.reduce((a, s) => a + s.distanceMeters, 0);
  const totalSeconds = rawSteps.reduce((a, s) => a + s.walkSeconds, 0);

  return {
    found: true,
    fromNode,
    toNode,
    totalMeters,
    totalSeconds,
    totalMinutes: Math.max(1, Math.round(totalSeconds / 60)),
    sameLocation: false,
    pathNodeIds,
    steps,
  };
}

function floorLabel(floor: number): string {
  if (floor === 0) return "Ground Floor";
  if (floor === 1) return "1st Floor";
  if (floor === 2) return "2nd Floor";
  if (floor === 3) return "3rd Floor";
  if (floor === 4) return "4th Floor";
  return `Floor ${floor}`;
}

const NAMED_WINGS = new Set([
  "Aakash Block",
  "Vayu Block",
  "Prudhvi Block",
  "Teja Block",
  "Varun Block",
  "Agni Block",
]);

function isVerticalNode(node?: CampusNode): boolean {
  return Boolean(node && (node.category === "lift" || node.category === "stairs"));
}

function isHubNode(node?: CampusNode): boolean {
  return Boolean(node && (node.wing === "AB Hub" || node.wing === "EF Hub"));
}

function isNorthCourtyardWing(wing?: string): boolean {
  return wing === "Prudhvi Block" || wing === "Teja Block";
}

function cleanPlaceEn(node: CampusNode): string {
  return node.name.split(" (")[0].trim();
}

function cleanPlaceTe(node: CampusNode): string {
  if (node.roomCode) {
    return node.roomCode.replace(/\s*\(.*?\)/g, "").trim();
  }
  return node.teName.split(" (")[0].trim();
}

function simplifyRouteSteps(
  rawSteps: RouteStep[],
  nodeMap: Map<string, CampusNode>
): RouteStep[] {
  if (rawSteps.length === 0) return rawSteps;

  const finalDestId = rawSteps[rawSteps.length - 1].toId;
  const merged: RouteStep[] = [];
  let i = 0;

  while (i < rawSteps.length) {
    const curr = rawSteps[i];
    const fromNode = nodeMap.get(curr.fromId);
    const toNode = nodeMap.get(curr.toId);

    // 1. Merge Main Gate -> Admin Block -> Academic Building Lobby
    if (
      curr.fromId === "main-gate" &&
      curr.toId === "admin-block" &&
      i + 1 < rawSteps.length &&
      rawSteps[i + 1].toId === "academic-lobby"
    ) {
      const next = rawSteps[i + 1];
      merged.push({
        fromId: curr.fromId,
        fromName: curr.fromName,
        toId: next.toId,
        toName: next.toName,
        distanceMeters: curr.distanceMeters + next.distanceMeters,
        walkSeconds: curr.walkSeconds + next.walkSeconds,
        instructionEn:
          "Walk straight from the Main Gate past Admin Block into the Main Academic Building.",
        instructionTe:
          "Main Gate నుండి నేరుగా Admin Block దాటి Main Academic Building లోకి వెళ్ళండి.",
      });
      i += 2;
      continue;
    }

    // 2. Vertical transition (Lift / West Stairs), absorbing redundant hub<->landing hops
    const startsHubBeforeVertical =
      isHubNode(fromNode) &&
      isVerticalNode(toNode) &&
      i + 1 < rawSteps.length &&
      (isVerticalNode(nodeMap.get(rawSteps[i + 1].toId)) ||
        rawSteps[i + 1].toId === "academic-lobby");

    const startsVerticalDirectly =
      isVerticalNode(toNode) &&
      (fromNode?.id === "academic-lobby" || isVerticalNode(fromNode));

    if (startsHubBeforeVertical || startsVerticalDirectly) {
      let j = i;
      let totalM = 0;
      let totalS = 0;

      if (startsHubBeforeVertical) {
        totalM += rawSteps[j].distanceMeters;
        totalS += rawSteps[j].walkSeconds;
        j++;
      }

      while (
        j < rawSteps.length &&
        (isVerticalNode(nodeMap.get(rawSteps[j].toId)) ||
          rawSteps[j].toId === "academic-lobby") &&
        (j === i ||
          (startsHubBeforeVertical && j === i + 1) ||
          isVerticalNode(nodeMap.get(rawSteps[j].fromId)))
      ) {
        totalM += rawSteps[j].distanceMeters;
        totalS += rawSteps[j].walkSeconds;
        j++;
        // Stop at Ground Lobby if path will next transition into another vertical shaft or outdoor exit
        if (rawSteps[j - 1].toId === "academic-lobby") break;
      }

      // Optionally absorb the landing -> hub step (stairs/lift -> AB-0x/EF-0x) so users don't see "step off landing into junction"
      if (
        j < rawSteps.length &&
        isVerticalNode(nodeMap.get(rawSteps[j].fromId)) &&
        isHubNode(nodeMap.get(rawSteps[j].toId))
      ) {
        totalM += rawSteps[j].distanceMeters;
        totalS += rawSteps[j].walkSeconds;
        j++;
      }

      const first = rawSteps[i];
      const last = rawSteps[j - 1];
      const entryNode = nodeMap.get(first.fromId);
      const exitNode = nodeMap.get(last.toId);
      const startFloor = entryNode?.floor ?? 0;
      const endFloor = exitNode?.floor ?? 0;

      if (startFloor !== endFloor) {
        const verticalSlice = rawSteps.slice(i, j);
        const usesLift = verticalSlice.some(
          (s) => nodeMap.get(s.toId)?.category === "lift"
        );
        const isWestStairs = verticalSlice.some(
          (s) => s.toId.includes("stairs-left") || s.fromId.includes("stairs-left")
        );
        const viaEn = usesLift
          ? startFloor === 0
            ? "Lift or East Stairs"
            : "Lift"
          : isWestStairs
            ? "West Stairs"
            : "Stairs";
        const viaTe = usesLift
          ? startFloor === 0
            ? "Lift లేదా East Stairs"
            : "Lift"
          : isWestStairs
            ? "West Stairs"
            : "Stairs";

        const dirEn = endFloor > startFloor ? "up" : "down";
        const dirTe = endFloor > startFloor ? "పైకి వెళ్ళండి" : "కిందకు దిగండి";
        const fromHubEn = isHubNode(entryNode)
          ? `From ${entryNode!.roomCode || cleanPlaceEn(entryNode!)}, `
          : "";
        const fromHubTe = isHubNode(entryNode) ? `${cleanPlaceTe(entryNode!)} నుండి ` : "";
        const prevStep = merged[merged.length - 1];
        const arrivedInsideAtLobby =
          entryNode?.id === "academic-lobby" &&
          prevStep &&
          prevStep.toId === "academic-lobby" &&
          prevStep.fromId !== "main-gate" &&
          prevStep.fromId !== "admin-block" &&
          prevStep.fromId !== "auditorium";
        const crossLobbyEn = arrivedInsideAtLobby
          ? "Cross the Ground Lobby and "
          : "";
        const crossLobbyTe = arrivedInsideAtLobby
          ? "Ground Lobby దాటి "
          : "";

        let instructionEn: string;
        let instructionTe: string;

        if (exitNode?.id === "academic-lobby") {
          instructionEn = `${fromHubEn}take the ${viaEn} down to the Ground Floor Lobby.`;
          instructionTe = `${fromHubTe}${viaTe} లో Ground Floor Lobby కి కిందకు దిగండి.`;
        } else if (last.toId === finalDestId && isHubNode(exitNode)) {
          instructionEn = `${fromHubEn}take the ${viaEn} ${dirEn} to the ${floorLabel(endFloor)} to reach ${cleanPlaceEn(exitNode!)}.`;
          instructionTe = `${fromHubTe}${viaTe} లో ${floorLabel(endFloor)} కి ${dirTe} — అక్కడే ${cleanPlaceTe(exitNode!)} ఉంటుంది.`;
        } else if (isHubNode(exitNode)) {
          const code = exitNode!.roomCode || cleanPlaceEn(exitNode!);
          instructionEn = `${crossLobbyEn}${fromHubEn}take the ${viaEn} ${dirEn} to the ${floorLabel(endFloor)} (at ${code}).`;
          instructionTe = `${crossLobbyTe}${fromHubTe}${viaTe} లో ${floorLabel(endFloor)} (${code}) కి ${dirTe}.`;
        } else {
          instructionEn = `${crossLobbyEn}${fromHubEn}take the ${viaEn} ${dirEn} to the ${floorLabel(endFloor)}.`;
          instructionTe = `${crossLobbyTe}${fromHubTe}${viaTe} లో ${floorLabel(endFloor)} కి ${dirTe}.`;
        }

        // Normalize sentence capitalization when starting mid-phrase
        instructionEn = instructionEn.charAt(0).toUpperCase() + instructionEn.slice(1);

        merged.push({
          fromId: first.fromId,
          fromName: first.fromName,
          toId: last.toId,
          toName: last.toName,
          distanceMeters: totalM,
          walkSeconds: totalS,
          instructionEn,
          instructionTe,
        });
        i = j;
        continue;
      }
    }

    // 3. Courtyard wing walk:
    // Covers moving along one wing (or continuously across Prudhvi <-> Teja) and exiting cleanly to a hub/transition
    const wing = toNode?.wing && NAMED_WINGS.has(toNode.wing)
      ? toNode.wing
      : fromNode?.wing && NAMED_WINGS.has(fromNode.wing) && curr.fromId !== curr.toId
        ? fromNode.wing
        : undefined;

    if (wing && (!toNode || toNode.floor === fromNode?.floor)) {
      let j = i;
      let totalM = 0;
      let totalS = 0;
      const seenWings: string[] = [];

      while (j < rawSteps.length) {
        const s = rawSteps[j];
        const sf = nodeMap.get(s.fromId);
        const st = nodeMap.get(s.toId);
        if (!sf || !st || (sf.floor ?? 0) !== (st.floor ?? 0)) break;

        const wFrom = sf.wing && NAMED_WINGS.has(sf.wing) ? sf.wing : undefined;
        const wTo = st.wing && NAMED_WINGS.has(st.wing) ? st.wing : undefined;

        const staysInSameWing = wTo === wing;
        const crossesNorthCourtyard =
          isNorthCourtyardWing(wing) &&
          wTo &&
          isNorthCourtyardWing(wTo) &&
          (seenWings.length <= 2);
        const exitsWingToHubOrTransition =
          wFrom &&
          seenWings.includes(wFrom) &&
          !wTo &&
          (isHubNode(st) || isVerticalNode(st));

        if (!staysInSameWing && !crossesNorthCourtyard && !exitsWingToHubOrTransition) {
          break;
        }

        if (wFrom && !seenWings.includes(wFrom)) seenWings.push(wFrom);
        if (wTo && !seenWings.includes(wTo)) seenWings.push(wTo);

        totalM += s.distanceMeters;
        totalS += s.walkSeconds;
        j++;

        if (exitsWingToHubOrTransition) break;
      }

      if (j > i + 1 || (j === i + 1 && isHubNode(fromNode) && toNode?.wing && NAMED_WINGS.has(toNode.wing))) {
        const last = rawSteps[j - 1];
        const destNode = nodeMap.get(last.toId)!;
        const destEn = isHubNode(destNode)
          ? destNode.roomCode || cleanPlaceEn(destNode)
          : cleanPlaceEn(destNode);
        const destTe = cleanPlaceTe(destNode);
        const fromHubPrefixEn = isHubNode(fromNode)
          ? `From ${fromNode!.roomCode || cleanPlaceEn(fromNode!)}, `
          : "";
        const fromHubPrefixTe = isHubNode(fromNode)
          ? `${cleanPlaceTe(fromNode!)} నుండి `
          : "";

        let instructionEn: string;
        let instructionTe: string;

        if (seenWings.length >= 2 && isNorthCourtyardWing(seenWings[0]) && isNorthCourtyardWing(seenWings[1])) {
          const [w1, w2] = seenWings;
          if (isHubNode(destNode) || isVerticalNode(destNode)) {
            instructionEn = `Walk past ${w1} and ${w2} corridors to ${destEn}.`;
            instructionTe = `${w1}, ${w2} కారిడార్ల ద్వారా ${destTe} దగ్గరకు వెళ్ళండి.`;
          } else {
            instructionEn = `Walk past ${w1} around the courtyard corner into ${w2} to reach ${destEn}.`;
            instructionTe = `${w1} కారిడార్‌ దాటి మూల వద్ద ${w2} లోకి తిరిగి నేరుగా ${destTe} వరకు వెళ్ళండి.`;
          }
        } else if (isHubNode(destNode) || isVerticalNode(destNode)) {
          instructionEn = `Walk along the ${wing} corridor to ${destEn}.`;
          instructionTe = `${wing} కారిడార్‌లో నేరుగా ${destTe} దగ్గరకు వెళ్ళండి.`;
        } else {
          instructionEn = `${fromHubPrefixEn}walk along the ${wing} corridor to ${destEn}.`;
          instructionTe = `${fromHubPrefixTe}${wing} కారిడార్‌లో నేరుగా ${destTe} వరకు వెళ్ళండి.`;
        }

        instructionEn = instructionEn.charAt(0).toUpperCase() + instructionEn.slice(1);

        merged.push({
          fromId: curr.fromId,
          fromName: curr.fromName,
          toId: last.toId,
          toName: last.toName,
          distanceMeters: totalM,
          walkSeconds: totalS,
          instructionEn,
          instructionTe,
        });
        i = j;
        continue;
      }
    }

    merged.push(curr);
    i++;
  }

  return merged;
}

export async function navigateToNextClass(
  collegeId: string,
  user: Pick<UserProfile, "id" | "role" | "section" | "sections">,
  fromLocationQuery?: string,
  atClock?: string
): Promise<NextClassNavigationResult> {
  const nextClass = await getNextClass(collegeId, user, atClock);
  if (!nextClass.slot || !fromLocationQuery) {
    return { nextClass, route: null };
  }
  const route = findShortestPath(collegeId, fromLocationQuery, nextClass.slot.nodeId);
  return { nextClass, route };
}
