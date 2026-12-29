// Generates config/colleges/viit-floors.json with exact architectural geometry and multi-floor graph
// matching VIIT's 2nd, 3rd, and 4th Floor Plan boards.

import fs from "node:fs";
import path from "node:path";

const S = Math.SQRT1_2; // 0.70710678

function fmt(n) {
  return Number(n.toFixed(1));
}

function diagRect(ox, oy, dx, dy, px, py, sAlong, lenAlong, sPerp, depthPerp) {
  const p1x = ox + dx * sAlong + px * sPerp;
  const p1y = oy + dy * sAlong + py * sPerp;
  const p2x = ox + dx * (sAlong + lenAlong) + px * sPerp;
  const p2y = oy + dy * (sAlong + lenAlong) + py * sPerp;
  const p3x = ox + dx * (sAlong + lenAlong) + px * (sPerp + depthPerp);
  const p3y = oy + dy * (sAlong + lenAlong) + py * (sPerp + depthPerp);
  const p4x = ox + dx * sAlong + px * (sPerp + depthPerp);
  const p4y = oy + dy * sAlong + py * (sPerp + depthPerp);

  const midAlong = sAlong + lenAlong / 2;
  const midPerp = sPerp + depthPerp / 2;
  const cx = ox + dx * midAlong + px * midPerp;
  const cy = oy + dy * midAlong + py * midPerp;

  // Point in the adjacent corridor right outside the room
  const corrPerp = sPerp < 0 ? sPerp + depthPerp + 12 : sPerp - 12;
  const corridorX = ox + dx * midAlong + px * corrPerp;
  const corridorY = oy + dy * midAlong + py * corrPerp;

  return {
    points: `${fmt(p1x)},${fmt(p1y)} ${fmt(p2x)},${fmt(p2y)} ${fmt(p3x)},${fmt(p3y)} ${fmt(p4x)},${fmt(p4y)}`,
    labelX: fmt(cx),
    labelY: fmt(cy),
    corridorPoint: { x: fmt(corridorX), y: fmt(corridorY) },
  };
}

// Wing origins & unit axes on 900x620 architectural canvas
const WINGS = {
  aakash: {
    // Runs SW from (295, 340); corridor on NW (-S,-S), rooms on SE (+S,+S) relative to corridor edge
    ox: 295, oy: 340, dx: -S, dy: S, px: S, py: S, labelRotate: -45,
  },
  vayu: {
    // Runs NW from (295, 260); corridor on SW (-S,+S), rooms on NE (+S,-S)
    ox: 295, oy: 260, dx: -S, dy: -S, px: S, py: -S, labelRotate: 45,
  },
  prudhvi: {
    // Runs NE from (330, 262); corridor on SE (+S,+S), rooms on NW (-S,-S)
    ox: 330, oy: 262, dx: S, dy: -S, px: -S, py: -S, labelRotate: -45,
  },
  teja: {
    // Runs SE from (450, 138); corridor on SW (-S,+S), rooms on NE (+S,-S)
    ox: 450, oy: 138, dx: S, dy: S, px: S, py: -S, labelRotate: 45,
  },
  varun: {
    // Runs NE from (605, 260); corridor on SE (+S,+S), rooms on NW (-S,-S)
    ox: 605, oy: 260, dx: S, dy: -S, px: -S, py: -S, labelRotate: -45,
  },
  agni: {
    // Runs SE from (605, 340); corridor on NE (+S,-S), rooms on SW (-S,+S)
    ox: 605, oy: 340, dx: S, dy: S, px: -S, py: S, labelRotate: 45,
  },
};

const FLOOR_TITLES = {
  2: { title: "SECOND FLOOR PLAN", shortTitle: "2nd Floor", te: "2nd Floor" },
  3: { title: "THIRD FLOOR PLAN", shortTitle: "3rd Floor", te: "3rd Floor" },
  4: { title: "FOURTH FLOOR PLAN", shortTitle: "4th Floor", te: "4th Floor" },
};

const FLOOR_SPECS = {
  2: {
    ab: { code: "AB-02", label: "AB-02 JUNCTION", category: "facility", color: "#574b44", aliases: ["ab-02", "ab02", "ab 02", "left hub 2nd floor"] },
    ef: { code: "EF-02", label: "EF-02 JUNCTION", category: "facility", color: "#574b44", aliases: ["ef-02", "ef02", "ef 02", "right hub 2nd floor"] },
    aakash: [
      { code: "A-21", label: "CSE STAFF ROOM-2", cat: "staff", color: "#a5a87a", aliases: ["cse staff room", "cse staff room 2", "cse staff"] },
      { code: "A-22", label: "CENTRE FOR COMPUTING", cat: "lab", color: "#9ba86c", aliases: ["centre for computing", "center for computing", "computing"] },
      { code: "A-23", label: "LECTURE HALL", cat: "lecture", color: "#798c66", aliases: [] },
      { code: "A-24", label: "LECTURE HALL", cat: "lecture", color: "#687b55", aliases: [] },
    ],
    vayu: [
      { code: "B-21(A)", label: "GENTS TOILET", cat: "toilet", color: "#c2c7cc", len: 24, aliases: ["gents toilet 2nd floor", "b-21a", "b21a", "boys washroom 2nd floor", "washroom 2nd floor"] },
      { code: "B-21(B)", label: "LADIES TOILET", cat: "toilet", color: "#d5d9de", len: 24, aliases: ["ladies toilet 2nd floor", "b-21b", "b21b", "girls washroom 2nd floor"] },
      { code: "B-22", label: "LECTURE HALL", cat: "lecture", color: "#8c939c", aliases: [] },
      { code: "B-23", label: "LECTURE HALL", cat: "lecture", color: "#767d87", aliases: [] },
      { code: "B-24", label: "LECTURE HALL", cat: "lecture", color: "#5f6770", aliases: [] },
    ],
    prudhvi: [
      { code: "C-21", label: "EEE STAFF ROOM", cat: "staff", color: "#a88d52", aliases: ["eee staff room", "eee staff"] },
      { code: "C-22", label: "LECTURE HALL", cat: "lecture", color: "#96855c", aliases: [] },
    ],
    teja: [
      { code: "D-21", label: "ECE STAFF ROOM", cat: "staff", color: "#4d3538", aliases: ["ece staff room", "ece staff"] },
      { code: "D-22", label: "VLSI ROOM", cat: "lab", color: "#785d5c", aliases: ["vlsi room", "vlsi lab", "vlsi"] },
      { code: "D-23", label: "DSP LAB", cat: "lab", color: "#8c7d7c", aliases: ["dsp lab", "dsp"] },
    ],
    varun: [
      { code: "E-21(A)", label: "GENTS TOILET", cat: "toilet", color: "#c2c7cc", len: 24, aliases: ["e-21a", "e21a", "gents toilet varun 2nd floor"] },
      { code: "E-21(B)", label: "LADIES TOILET", cat: "toilet", color: "#d5d9de", len: 24, aliases: ["e-21b", "e21b", "ladies toilet varun 2nd floor"] },
      { code: "E-22", label: "LCS ROOM", cat: "lab", color: "#80a3a8", aliases: ["lcs room", "lcs"] },
      { code: "E-23", label: "LECTURE HALL", cat: "lecture", color: "#6c97a3", aliases: [] },
      { code: "E-24", label: "LECTURE HALL", cat: "lecture", color: "#548a9c", aliases: [] },
    ],
    agni: [
      { code: "F-21", label: "MECH STAFF ROOM", cat: "staff", color: "#c7b9ae", aliases: ["mech staff room", "mech staff"] },
      { code: "F-22", label: "LECTURE HALL", cat: "lecture", color: "#b89681", aliases: [] },
      { code: "F-23", label: "LECTURE HALL", cat: "lecture", color: "#ba7d66", aliases: [] },
    ],
    gBlock: {
      code: "G-02",
      label: "G-02 LIBRARY",
      cat: "facility",
      color: "#5b5539",
      aliases: ["library", "central library", "digital library", "staff area", "g-02", "g02", "g2", "లైబ్రరీ"],
      subLabels: [
        { text: "G-02 LIBRARY", x: 450, y: 492 },
        { text: "DIGITAL LIBRARY", x: 356, y: 422, rotate: -45 },
        { text: "STAFF AREA", x: 374, y: 400, rotate: -45 },
      ],
    },
  },
  3: {
    ab: { code: "AB-03", label: "AB-03 LECTURE HALL", category: "lecture", color: "#8c7f72", aliases: ["ab-03", "ab03", "ab 03"] },
    ef: { code: "EF-03", label: "EF-03 LECTURE HALL", category: "lecture", color: "#8c7f72", aliases: ["ef-03", "ef03", "ef 03"] },
    aakash: [
      { code: "A-31", label: "LECTURE HALL", cat: "lecture", color: "#adb57a", aliases: [] },
      { code: "A-32", label: "LECTURE HALL", cat: "lecture", color: "#a4b36d", aliases: [] },
      { code: "A-33", label: "LECTURE HALL", cat: "lecture", color: "#8fa465", aliases: [] },
      { code: "A-34", label: "LECTURE HALL", cat: "lecture", color: "#769454", aliases: [] },
    ],
    vayu: [
      { code: "B-31", label: "ELECTRICAL PROJECTS LAB", cat: "lab", color: "#c9cfd4", aliases: ["electrical projects lab", "projects lab"] },
      { code: "B-32", label: "RESEARCH LAB", cat: "lab", color: "#b6bec4", aliases: ["research lab"] },
      { code: "B-33", label: "LECTURE HALL", cat: "lecture", color: "#a2acb3", aliases: [] },
      { code: "B-34", label: "IQAC OFFICE", cat: "staff", color: "#8896a3", aliases: ["iqac", "iqac office"] },
    ],
    prudhvi: [
      { code: "C-31", label: "EEE STAFF ROOM", cat: "staff", color: "#c29c46", aliases: ["eee staff room 3rd floor", "c31"] },
      { code: "C-32", label: "POWER SYSTEM LAB", cat: "lab", color: "#c9b377", aliases: ["power system lab", "power systems lab"] },
    ],
    teja: [
      { code: "D-31", label: "ECE STAFF ROOM", cat: "staff", color: "#8a687f", aliases: ["ece staff room 3rd floor", "d31"] },
      { code: "D-32", label: "DIGITAL COMMUNICATION LAB", cat: "lab", color: "#a8989c", aliases: ["digital communication lab", "dc lab"] },
      { code: "D-33", label: "IC/PDC LAB", cat: "lab", color: "#c4b6a3", aliases: ["ic lab", "pdc lab", "ic/pdc lab"] },
      { code: "D-34", label: "EDC/ECA LAB", cat: "lab", color: "#d1ccb6", aliases: ["edc lab", "eca lab", "edc/eca lab"] },
    ],
    varun: [
      { code: "E-31", label: "LECTURE HALL", cat: "lecture", color: "#d9dad5", aliases: [] },
      { code: "E-32", label: "LECTURE HALL", cat: "lecture", color: "#c9d2d4", aliases: [] },
      { code: "E-33", label: "LECTURE HALL", cat: "lecture", color: "#b4cbd1", aliases: [] },
      { code: "E-34", label: "CIVIL STAFF ROOM", cat: "staff", color: "#92c5d4", aliases: ["civil staff room", "civil staff"] },
    ],
    agni: [
      { code: "F-31", label: "MECH STAFF ROOM", cat: "staff", color: "#d9cec3", aliases: ["mech staff room 3rd floor", "f31"] },
      { code: "F-32", label: "LECTURE HALL", cat: "lecture", color: "#c79db3", aliases: [] },
      { code: "F-33", label: "LECTURE HALL", cat: "lecture", color: "#cfbaa6", aliases: [] },
      { code: "F-34", label: "LECTURE HALL", cat: "lecture", color: "#d49772", aliases: [] },
    ],
    gBlock: {
      code: "G-03",
      label: "G-03 ARYABATTA CENTER FOR COMPUTING",
      cat: "center",
      color: "#8e9453",
      aliases: [
        "g-03", "g03", "g3", "aryabatta", "aryabatta center", "aryabatta computing",
        "mark zuckerberg", "edgar f codd", "edgar codd", "tim berners lee", "tim berners-lee",
        "larry page", "dennis ritchie", "james gosling", "r&d cell", "central information system",
      ],
      subLabels: [
        { text: "G-03 ARYABATTA CENTER", x: 450, y: 486 },
        { text: "MARK ZUCKERBERG", x: 378, y: 416, rotate: 45 },
        { text: "EDGAR F. CODD", x: 356, y: 438, rotate: 45 },
        { text: "TIM BERNERS-LEE", x: 404, y: 486, rotate: 45 },
        { text: "LARRY PAGE", x: 458, y: 506, rotate: -45 },
        { text: "DENNIS RITCHIE", x: 515, y: 410, rotate: -45 },
        { text: "JAMES GOSLING", x: 538, y: 435, rotate: -45 },
        { text: "R&D CELL", x: 492, y: 472, rotate: 45 },
      ],
    },
  },
  4: {
    ab: { code: "AB-04", label: "AB-04 COMPUTER PROGRAMMING HALL", category: "lab", color: "#6e5c55", aliases: ["ab-04", "ab04", "ab 04", "computer programming hall", "cp hall"] },
    ef: { code: "EF-04", label: "EF-04 DRAWING HALL", category: "lab", color: "#6e5c55", aliases: ["ef-04", "ef04", "ef 04", "drawing hall"] },
    aakash: [
      { code: "A-41", label: "IT STAFF ROOM", cat: "staff", color: "#a5a87a", aliases: ["it staff room", "it staff"] },
      { code: "A-42", label: "LECTURE HALL", cat: "lecture", color: "#9ba86c", aliases: [] },
      { code: "A-43 (E-43)", label: "LECTURE HALL", cat: "lecture", color: "#798c66", aliases: ["a-43", "a43", "e-43 aakash"] },
      { code: "A-44 (E-44)", label: "LECTURE HALL", cat: "lecture", color: "#687b55", aliases: ["a-44", "a44", "e-44 aakash"] },
    ],
    vayu: [
      { code: "B-41(A)", label: "GENTS TOILETS", cat: "toilet", color: "#c2c7cc", len: 24, aliases: ["b-41a", "b41a", "gents toilet 4th floor"] },
      { code: "B-41(B)", label: "LADIES TOILETS", cat: "toilet", color: "#d5d9de", len: 24, aliases: ["b-41b", "b41b", "ladies toilet 4th floor"] },
      { code: "B-42", label: "LECTURE HALL", cat: "lecture", color: "#8c939c", aliases: [] },
      { code: "B-43", label: "LECTURE HALL", cat: "lecture", color: "#767d87", aliases: [] },
      { code: "B-44", label: "LECTURE HALL", cat: "lecture", color: "#5f6770", aliases: [] },
    ],
    prudhvi: [
      { code: "C-41", label: "ELECTRICAL CIRCUITS LAB", cat: "lab", color: "#a4acb3", aliases: ["electrical circuits lab", "circuits lab"] },
      { code: "C-42", label: "ELECTRICAL MEASUREMENTS LAB", cat: "lab", color: "#959ca3", aliases: ["electrical measurements lab", "measurements lab"] },
      { code: "C-43", label: "CONTROL SYSTEMS LAB", cat: "lab", color: "#878e96", aliases: ["control systems lab", "control systems"] },
    ],
    teja: [
      { code: "D-41", label: "LECTURE HALL", cat: "lecture", color: "#4d3538", aliases: [] },
      { code: "D-42", label: "LECTURE HALL", cat: "lecture", color: "#785d5c", aliases: [] },
      { code: "D-43", label: "LECTURE HALL", cat: "lecture", color: "#8c7d7c", aliases: [] },
      { code: "D-44", label: "LECTURE HALL", cat: "lecture", color: "#a6a2a0", aliases: [] },
    ],
    varun: [
      { code: "E-41(A)", label: "GENTS TOILET", cat: "toilet", color: "#c2c7cc", len: 24, aliases: ["e-41a", "e41a", "gents toilet varun 4th floor"] },
      { code: "E-41(B)", label: "LADIES TOILET", cat: "toilet", color: "#d5d9de", len: 24, aliases: ["e-41b", "e41b", "ladies toilet varun 4th floor"] },
      { code: "E-42", label: "LECTURE HALL", cat: "lecture", color: "#80a3a8", aliases: [] },
      { code: "E-43", label: "LECTURE HALL", cat: "lecture", color: "#6c97a3", aliases: [] },
      { code: "E-44", label: "CIVIL STAFF ROOM-2", cat: "staff", color: "#548a9c", aliases: ["civil staff room 2", "civil staff 2"] },
    ],
    agni: [
      { code: "F-41", label: "LECTURE HALL", cat: "lecture", color: "#c7b9ae", aliases: [] },
      { code: "F-42", label: "LECTURE HALL", cat: "lecture", color: "#bda89b", aliases: [] },
      { code: "F-43", label: "LECTURE HALL", cat: "lecture", color: "#b89681", aliases: [] },
      { code: "F-44", label: "LECTURE HALL", cat: "lecture", color: "#ba7d66", aliases: [] },
    ],
    gBlock: {
      code: "G-04",
      label: "G-04 ABDUL KALAM CENTER FOR NATIONAL BUILDING",
      cat: "center",
      color: "#5b5539",
      aliases: [
        "g-04", "g04", "g4", "abdul kalam", "abdul kalam center",
        "board room", "meeting hall", "cabin", "cabins",
      ],
      subLabels: [
        { text: "G-04 ABDUL KALAM CENTER", x: 450, y: 486 },
        { text: "BOARD ROOM", x: 525, y: 392, rotate: 45 },
        { text: "MEETING HALL", x: 548, y: 414, rotate: 45 },
        { text: "CABINS 1–18", x: 378, y: 446, rotate: 45 },
      ],
    },
  },
};

function makeRoomAliases(code, label, floor, wing, extra) {
  const clean = code.replace(/\s*\(.*?\)/g, "").trim();
  const compact = clean.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  const noHyphen = code.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  return Array.from(
    new Set([
      code.toLowerCase(),
      clean.toLowerCase(),
      compact,
      noHyphen,
      `${clean.toLowerCase()} ${label.toLowerCase()}`,
      `${wing.toLowerCase()} ${floor}`,
      ...extra.map((e) => e.toLowerCase()),
    ])
  );
}

const nodes = [];
const edges = [];
const floorPlans = [];

function addEdge(from, to, distanceMeters, walkSeconds, en, te, revEn, revTe) {
  edges.push({
    from,
    to,
    distanceMeters,
    walkSeconds,
    instructionEn: en,
    instructionTe: te,
    reverseInstructionEn: revEn,
    reverseInstructionTe: revTe,
  });
}

for (const floor of [2, 3, 4]) {
  const spec = FLOOR_SPECS[floor];
  const fTitle = FLOOR_TITLES[floor];
  const rooms = [];
  const corridorSegments = [];

  // Helper to lay out a diagonal wing
  function layoutWing(wingKey, wingName, list, startOffset, perpOffset, depth = 46, fixedLen = null) {
    const w = WINGS[wingKey];
    const roomDefaultLen = fixedLen || (list.length <= 3 ? 58 : 46);
    const totalLen = list.reduce((acc, r) => acc + (r.len || roomDefaultLen), 0);
    // Add corridor line along wing
    const corrPerp = perpOffset - 12;
    corridorSegments.push({
      x1: fmt(w.ox + w.dx * (startOffset - 18) + w.px * corrPerp),
      y1: fmt(w.oy + w.dy * (startOffset - 18) + w.py * corrPerp),
      x2: fmt(w.ox + w.dx * (startOffset + totalLen + 6) + w.px * corrPerp),
      y2: fmt(w.oy + w.dy * (startOffset + totalLen + 6) + w.py * corrPerp),
    });

    let cursor = startOffset;
    const wingNodeIds = [];
    for (const r of list) {
      const len = r.len || roomDefaultLen;
      const geom = diagRect(w.ox, w.oy, w.dx, w.dy, w.px, w.py, cursor, len, perpOffset, depth);
      const slug = r.code.toLowerCase().replace(/[^a-z0-9]+/g, "");
      const nodeId = `f${floor}-${slug}`;

      nodes.push({
        id: nodeId,
        name: `${r.code} ${r.label} (${fTitle.shortTitle}, ${wingName})`,
        teName: `${r.code} (${fTitle.te}, ${wingName})`,
        aliases: makeRoomAliases(r.code, r.label, floor, wingName, r.aliases),
        category: r.cat,
        floor,
        wing: wingName,
        roomCode: r.code,
        floorInfo: `${fTitle.shortTitle} • ${wingName}`,
        coords: geom.corridorPoint,
      });

      rooms.push({
        nodeId,
        roomCode: r.code,
        label: r.label,
        wing: wingName,
        category: r.cat,
        color: r.color,
        type: "polygon",
        points: geom.points,
        labelX: geom.labelX,
        labelY: geom.labelY,
        labelRotate: w.labelRotate,
      });

      wingNodeIds.push({ nodeId, code: r.code, label: r.label });
      cursor += len;
    }

    // Sequential wing corridor edges
    for (let i = 0; i < wingNodeIds.length - 1; i++) {
      const a = wingNodeIds[i];
      const b = wingNodeIds[i + 1];
      addEdge(
        a.nodeId,
        b.nodeId,
        12,
        10,
        `Walk along the ${wingName} corridor from ${a.code} to ${b.code}.`,
        `${wingName} కారిడార్‌లో ${a.code} నుండి ${b.code} వరకు వెళ్ళండి.`,
        `Walk back along the ${wingName} corridor from ${b.code} to ${a.code}.`,
        `${wingName} కారిడార్‌లో ${b.code} నుండి ${a.code} వరకు వెనక్కి వెళ్ళండి.`
      );
    }

    return wingNodeIds;
  }

  // Semicircular Junctions AB-0x and EF-0x
  const abId = `f${floor}-ab`;
  nodes.push({
    id: abId,
    name: `${spec.ab.label} (${fTitle.shortTitle})`,
    teName: `${spec.ab.code} (${fTitle.te})`,
    aliases: makeRoomAliases(spec.ab.code, spec.ab.label, floor, "AB Hub", spec.ab.aliases),
    category: spec.ab.category,
    floor,
    wing: "AB Hub",
    roomCode: spec.ab.code,
    floorInfo: `${fTitle.shortTitle} • West Junction`,
    coords: { x: 274, y: 300 },
  });
  rooms.push({
    nodeId: abId,
    roomCode: spec.ab.code,
    label: spec.ab.label.replace(`${spec.ab.code} `, ""),
    wing: "AB Hub",
    category: spec.ab.category,
    color: spec.ab.color,
    type: "path",
    d: "M 268 258 A 48 48 0 0 0 268 342 Z",
    labelX: 244,
    labelY: 300,
    labelRotate: 0,
  });

  const efId = `f${floor}-ef`;
  nodes.push({
    id: efId,
    name: `${spec.ef.label} (${fTitle.shortTitle})`,
    teName: `${spec.ef.code} (${fTitle.te})`,
    aliases: makeRoomAliases(spec.ef.code, spec.ef.label, floor, "EF Hub", spec.ef.aliases),
    category: spec.ef.category,
    floor,
    wing: "EF Hub",
    roomCode: spec.ef.code,
    floorInfo: `${fTitle.shortTitle} • East Junction`,
    coords: { x: 626, y: 300 },
  });
  rooms.push({
    nodeId: efId,
    roomCode: spec.ef.code,
    label: spec.ef.label.replace(`${spec.ef.code} `, ""),
    wing: "EF Hub",
    category: spec.ef.category,
    color: spec.ef.color,
    type: "path",
    d: "M 632 258 A 48 48 0 0 1 632 342 Z",
    labelX: 656,
    labelY: 300,
    labelRotate: 0,
  });

  // Left & Right Stairs + Lift nodes on each floor
  const leftStairsId = `f${floor}-stairs-left`;
  nodes.push({
    id: leftStairsId,
    name: `West Stairs Landing (${fTitle.shortTitle})`,
    teName: `వెస్ట్ స్టెయిర్స్ (${fTitle.te})`,
    aliases: [`west stairs ${floor}`, `left stairs ${floor}`, `landing ${floor}`],
    category: "stairs",
    floor,
    wing: "Prudhvi/Vayu Landing",
    roomCode: `ST-W${floor}`,
    coords: { x: 298, y: 266 },
  });
  rooms.push({
    nodeId: leftStairsId,
    roomCode: "STAIRS",
    label: "LANDING",
    wing: "Transition",
    category: "stairs",
    color: "#9ca3af",
    type: "polygon",
    points: "286,256 306,236 318,248 298,268",
    labelX: 302,
    labelY: 252,
    labelRotate: -45,
  });

  const liftId = `f${floor}-lift`;
  nodes.push({
    id: liftId,
    name: `Lift & East Stairs (${fTitle.shortTitle})`,
    teName: `లిఫ్ట్ & ఈస్ట్ స్టెయిర్స్ (${fTitle.te})`,
    aliases: [`lift ${floor}`, `elevator ${floor}`, `east stairs ${floor}`, `teja lift ${floor}`],
    category: "lift",
    floor,
    wing: "Teja/Varun Lift",
    roomCode: `LIFT-F${floor}`,
    coords: { x: 586, y: 274 },
  });
  rooms.push({
    nodeId: liftId,
    roomCode: "LIFT",
    label: "LIFT / STAIRS",
    wing: "Transition",
    category: "lift",
    color: "#d4c36a",
    type: "polygon",
    points: "566,252 578,240 590,252 578,264",
    labelX: 578,
    labelY: 252,
    labelRotate: 45,
  });

  // Layout all 6 diagonal wings (all rooms sit on +perp side of their corridor)
  const aakash = layoutWing("aakash", "Aakash Block", spec.aakash, 36, 16, 46);
  const vayu = layoutWing("vayu", "Vayu Block", spec.vayu, 30, 16, 46);
  const prudhvi = layoutWing("prudhvi", "Prudhvi Block", spec.prudhvi, 12, 16, 42, spec.prudhvi.length >= 3 ? 44 : 58);
  const teja = layoutWing("teja", "Teja Block", spec.teja, 10, 14, 42, spec.teja.length >= 4 ? 35 : 46);
  const varun = layoutWing("varun", "Varun Block", spec.varun, 34, 16, 46);
  const agni = layoutWing("agni", "Agni Block", spec.agni, 36, 16, 46);

  // G Block (bottom chevron)
  const gId = `f${floor}-${spec.gBlock.code.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
  nodes.push({
    id: gId,
    name: `${spec.gBlock.label} (${fTitle.shortTitle})`,
    teName: `${spec.gBlock.code} (${fTitle.te})`,
    aliases: makeRoomAliases(spec.gBlock.code, spec.gBlock.label, floor, "G Block", spec.gBlock.aliases),
    category: spec.gBlock.cat,
    floor,
    wing: "G Block",
    roomCode: spec.gBlock.code,
    floorInfo: `${fTitle.shortTitle} • G Block`,
    coords: { x: 450, y: 465 },
  });
  rooms.push({
    nodeId: gId,
    roomCode: spec.gBlock.code,
    label: spec.gBlock.label,
    wing: "G Block",
    category: spec.gBlock.cat,
    color: spec.gBlock.color,
    type: "polygon",
    points: "320,415 362,373 450,461 538,373 580,415 450,545",
    labelX: 450,
    labelY: 495,
    labelRotate: 0,
    subLabels: spec.gBlock.subLabels,
  });

  // Hub & Courtyard Corridor Connections on this floor
  addEdge(
    abId,
    aakash[0].nodeId,
    18,
    15,
    `From ${spec.ab.code} junction, turn into Aakash Block 3.66m corridor to reach ${aakash[0].code}.`,
    `${spec.ab.code} నుండి Aakash Block కారిడార్‌లోకి తిరిగి ${aakash[0].code} కి వెళ్ళండి.`,
    `Walk down Aakash Block corridor from ${aakash[0].code} back to ${spec.ab.code}.`,
    `${aakash[0].code} నుండి Aakash Block కారిడార్‌ ద్వారా ${spec.ab.code} జంక్షన్‌కి రండి.`
  );
  addEdge(
    abId,
    vayu[0].nodeId,
    18,
    15,
    `From ${spec.ab.code}, enter Vayu Block corridor toward ${vayu[0].code}.`,
    `${spec.ab.code} నుండి Vayu Block కారిడార్‌లో ${vayu[0].code} వైపు వెళ్ళండి.`,
    `Walk down Vayu Block corridor from ${vayu[0].code} back to ${spec.ab.code}.`,
    `${vayu[0].code} నుండి Vayu Block కారిడార్‌లో ${spec.ab.code} జంక్షన్‌కి రండి.`
  );
  addEdge(
    abId,
    leftStairsId,
    15,
    12,
    `Walk from ${spec.ab.code} to the West Stairs landing.`,
    `${spec.ab.code} నుండి West Stairs దగ్గరకు వెళ్ళండి.`,
    `Exit the West Stairs into ${spec.ab.code} junction.`,
    `West Stairs నుండి ${spec.ab.code} జంక్షన్‌లోకి రండి.`
  );
  addEdge(
    leftStairsId,
    prudhvi[0].nodeId,
    16,
    14,
    `Walk northeast from West Stairs along Prudhvi Block corridor to ${prudhvi[0].code}.`,
    `West Stairs నుండి Prudhvi Block కారిడార్‌లో ${prudhvi[0].code} కి వెళ్ళండి.`,
    `Walk southwest along Prudhvi Block corridor from ${prudhvi[0].code} to West Stairs.`,
    `${prudhvi[0].code} నుండి Prudhvi Block కారిడార్‌లో West Stairs కి రండి.`
  );
  addEdge(
    prudhvi[prudhvi.length - 1].nodeId,
    teja[0].nodeId,
    25,
    20,
    `Turn right around the north courtyard corner past Open-to-Sky from ${prudhvi[prudhvi.length - 1].code} into Teja Block (${teja[0].code}).`,
    `${prudhvi[prudhvi.length - 1].code} వద్ద కుడివైపు తిరిగి Teja Block లోని ${teja[0].code} కి వెళ్ళండి.`,
    `Turn left around the north courtyard corner from ${teja[0].code} into Prudhvi Block (${prudhvi[prudhvi.length - 1].code}).`,
    `${teja[0].code} నుండి ఎడమవైపు తిరిగి Prudhvi Block లోని ${prudhvi[prudhvi.length - 1].code} కి వెళ్ళండి.`
  );
  addEdge(
    teja[teja.length - 1].nodeId,
    liftId,
    14,
    12,
    `Continue past ${teja[teja.length - 1].code} to the Lift & East Stairs.`,
    `${teja[teja.length - 1].code} దాటి Lift & East Stairs దగ్గరకు వెళ్ళండి.`,
    `Walk from the Lift into Teja Block corridor toward ${teja[teja.length - 1].code}.`,
    `Lift నుండి Teja Block కారిడార్‌లోకి ${teja[teja.length - 1].code} వైపు వెళ్ళండి.`
  );
  addEdge(
    liftId,
    efId,
    18,
    15,
    `Walk past Open-to-Sky from the Lift into ${spec.ef.code} junction.`,
    `Lift నుండి Open-to-Sky దాటి ${spec.ef.code} జంక్షన్‌లోకి వెళ్ళండి.`,
    `Walk from ${spec.ef.code} toward the Lift & Teja Block.`,
    `${spec.ef.code} నుండి Lift & Teja Block వైపు వెళ్ళండి.`
  );
  addEdge(
    efId,
    varun[0].nodeId,
    18,
    15,
    `From ${spec.ef.code}, walk northeast into Varun Block corridor to ${varun[0].code}.`,
    `${spec.ef.code} నుండి Varun Block కారిడార్‌లో ${varun[0].code} కి వెళ్ళండి.`,
    `Walk southwest along Varun Block corridor from ${varun[0].code} to ${spec.ef.code}.`,
    `${varun[0].code} నుండి Varun Block కారిడార్‌లో ${spec.ef.code} కి రండి.`
  );
  addEdge(
    efId,
    agni[0].nodeId,
    18,
    15,
    `From ${spec.ef.code}, walk southeast into Agni Block corridor to ${agni[0].code}.`,
    `${spec.ef.code} నుండి Agni Block కారిడార్‌లో ${agni[0].code} కి వెళ్ళండి.`,
    `Walk northwest along Agni Block corridor from ${agni[0].code} to ${spec.ef.code}.`,
    `${agni[0].code} నుండి Agni Block కారిడార్‌లో ${spec.ef.code} కి రండి.`
  );
  addEdge(
    abId,
    gId,
    38,
    30,
    `From ${spec.ab.code}, take the south courtyard walkway past Open-to-Sky to ${spec.gBlock.label}.`,
    `${spec.ab.code} నుండి దక్షిణ కారిడార్‌లో వెళితే ${spec.gBlock.code} వస్తుంది.`,
    `Exit ${spec.gBlock.code} on the west side past Open-to-Sky to ${spec.ab.code}.`,
    `${spec.gBlock.code} పడమర దారి నుండి ${spec.ab.code} జంక్షన్‌కి రండి.`
  );
  addEdge(
    efId,
    gId,
    38,
    30,
    `From ${spec.ef.code}, take the south courtyard walkway past Open-to-Sky to ${spec.gBlock.label}.`,
    `${spec.ef.code} నుండి దక్షిణ కారిడార్‌లో వెళితే ${spec.gBlock.code} వస్తుంది.`,
    `Exit ${spec.gBlock.code} on the east side past Open-to-Sky to ${spec.ef.code}.`,
    `${spec.gBlock.code} తూర్పు దారి నుండి ${spec.ef.code} జంక్షన్‌కి రండి.`
  );

  floorPlans.push({
    floor,
    title: fTitle.title,
    shortTitle: fTitle.shortTitle,
    liftNodeId: liftId,
    stairsNodeIds: [leftStairsId, liftId],
    rooms,
    corridorSegments,
  });
}

// Outdoor -> Main Academic Building -> Vertical Lift/Stairs transitions
addEdge(
  "academic-lobby",
  "f2-lift",
  20,
  30,
  "Take the Lift or East Stairs up from Ground Lobby to the 2nd Floor.",
  "Ground Lobby నుండి Lift లేదా Stairs లో 2nd Floor కి వెళ్ళండి.",
  "Take the Lift or East Stairs down from 2nd Floor to Ground Lobby.",
  "2nd Floor నుండి Lift లో Ground Lobby కి దిగండి."
);
addEdge(
  "academic-lobby",
  "f2-stairs-left",
  20,
  32,
  "Take the West Stairs up from Ground Lobby to 2nd Floor (near Aakash/Vayu).",
  "Ground Lobby నుండి West Stairs లో 2nd Floor కి వెళ్ళండి.",
  "Take the West Stairs down from 2nd Floor to Ground Lobby.",
  "2nd Floor West Stairs నుండి Ground Lobby కి దిగండి."
);

// Direct Lift connections between floors 2, 3, and 4
addEdge("f2-lift", "f3-lift", 10, 20, "Take the Lift/Stairs up 1 floor from 2nd Floor to 3rd Floor.", "Lift లో 2nd Floor నుండి 3rd Floor కి వెళ్ళండి.", "Take the Lift/Stairs down 1 floor from 3rd Floor to 2nd Floor.", "Lift లో 3rd Floor నుండి 2nd Floor కి దిగండి.");
addEdge("f3-lift", "f4-lift", 10, 20, "Take the Lift/Stairs up 1 floor from 3rd Floor to 4th Floor.", "Lift లో 3rd Floor నుండి 4th Floor కి వెళ్ళండి.", "Take the Lift/Stairs down 1 floor from 4th Floor to 3rd Floor.", "Lift లో 4th Floor నుండి 3rd Floor కి దిగండి.");
addEdge("f2-lift", "f4-lift", 15, 28, "Take the Lift directly up from 2nd Floor to 4th Floor.", "Lift లో నేరుగా 2nd Floor నుండి 4th Floor కి వెళ్ళండి.", "Take the Lift directly down from 4th Floor to 2nd Floor.", "Lift లో నేరుగా 4th Floor నుండి 2nd Floor కి దిగండి.");

addEdge("f2-stairs-left", "f3-stairs-left", 14, 24, "Take the West Stairs up from 2nd Floor to 3rd Floor.", "West Stairs లో 2nd Floor నుండి 3rd Floor కి వెళ్ళండి.", "Take the West Stairs down from 3rd Floor to 2nd Floor.", "West Stairs లో 3rd Floor నుండి 2nd Floor కి దిగండి.");
addEdge("f3-stairs-left", "f4-stairs-left", 14, 24, "Take the West Stairs up from 3rd Floor to 4th Floor.", "West Stairs లో 3rd Floor నుండి 4th Floor కి వెళ్ళండి.", "Take the West Stairs down from 4th Floor to 3rd Floor.", "West Stairs లో 4th Floor నుండి 3rd Floor కి దిగండి.");

const outPath = path.join(process.cwd(), "config", "colleges", "viit-floors.json");
fs.writeFileSync(outPath, JSON.stringify({ nodes, edges, floorPlans }, null, 2), "utf8");
console.log(`Generated ${outPath}: nodes=${nodes.length}, edges=${edges.length}, floors=${floorPlans.length}`);
