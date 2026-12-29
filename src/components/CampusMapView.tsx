"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Compass, Layers, MapPin, Navigation, Search } from "lucide-react";
import type { CampusEdge, CampusNode, FloorPlanConfig } from "@/types/campus";

interface NavigationRoute {
  found: boolean;
  fromNode: CampusNode | null;
  toNode: CampusNode | null;
  totalMeters: number;
  totalSeconds: number;
  totalMinutes: number;
  sameLocation: boolean;
  pathNodeIds: string[];
  steps: Array<{
    fromId: string;
    fromName: string;
    toId: string;
    toName: string;
    distanceMeters: number;
    walkSeconds: number;
    instructionEn: string;
    instructionTe: string;
  }>;
  error?: string;
}

interface CampusMapViewProps {
  collegeId: string;
  highlightedRoute?: NavigationRoute | null;
}

export default function CampusMapView({
  collegeId,
  highlightedRoute,
}: CampusMapViewProps) {
  const [nodes, setNodes] = useState<CampusNode[]>([]);
  const [edges, setEdges] = useState<CampusEdge[]>([]);
  const [floorPlans, setFloorPlans] = useState<FloorPlanConfig[]>([]);
  const [activeView, setActiveView] = useState<number>(2); // 0 = Outdoor, 2/3/4 = Floors
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [roomSearch, setRoomSearch] = useState("");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [route, setRoute] = useState<NavigationRoute | null>(null);
  const [lang, setLang] = useState<"te" | "en">("te");

  useEffect(() => {
    fetch(`/api/navigation?collegeId=${encodeURIComponent(collegeId)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.graph) {
          const allNodes: CampusNode[] = d.graph.nodes || [];
          const fps: FloorPlanConfig[] = d.graph.floorPlans || [];
          setNodes(allNodes);
          setEdges(d.graph.edges || []);
          setFloorPlans(fps);
          setActiveView(fps.length > 0 ? fps[0].floor : 0);

          if (allNodes.length >= 2) {
            const gate = allNodes.find((n) => n.id === "main-gate") || allNodes[0];
            const lib =
              allNodes.find((n) => n.id === "f2-g02") ||
              allNodes[Math.min(4, allNodes.length - 1)];
            setFromId(gate.id);
            setToId(lib.id);
          }
        }
      })
      .catch(() => {});
  }, [collegeId]);

  useEffect(() => {
    if (highlightedRoute) {
      setRoute(highlightedRoute);
      if (highlightedRoute.fromNode) setFromId(highlightedRoute.fromNode.id);
      if (highlightedRoute.toNode) {
        setToId(highlightedRoute.toNode.id);
        setSelectedNodeId(highlightedRoute.toNode.id);
        if (typeof highlightedRoute.toNode.floor === "number") {
          setActiveView(highlightedRoute.toNode.floor);
        }
      }
    }
  }, [highlightedRoute]);

  async function calculatePath(f = fromId, t = toId) {
    if (!f || !t) return;
    const res = await fetch("/api/navigation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ collegeId, from: f, to: t }),
    });
    const data = await res.json();
    if (data.route) {
      setRoute(data.route);
      if (data.route.toNode && typeof data.route.toNode.floor === "number") {
        setActiveView(data.route.toNode.floor);
      }
    }
  }

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const outdoorNodes = useMemo(
    () => nodes.filter((n) => !n.floor || n.floor === 0),
    [nodes]
  );

  const groupedNodes = useMemo(() => {
    const groups: Array<{ label: string; items: CampusNode[] }> = [
      { label: "Outdoor Campus", items: outdoorNodes },
    ];
    for (const fp of floorPlans) {
      groups.push({
        label: fp.shortTitle,
        items: nodes.filter((n) => n.floor === fp.floor),
      });
    }
    return groups;
  }, [nodes, outdoorNodes, floorPlans]);

  const searchMatches = useMemo(() => {
    const q = roomSearch.trim().toLowerCase();
    if (!q) return [];
    const qCompact = q.replace(/[^a-z0-9]/g, "");
    return nodes
      .filter((n) => {
        if (n.name.toLowerCase().includes(q)) return true;
        if (n.roomCode && n.roomCode.toLowerCase().replace(/[^a-z0-9]/g, "").includes(qCompact)) {
          return true;
        }
        return n.aliases.some((a) => a.toLowerCase().includes(q));
      })
      .slice(0, 8);
  }, [nodes, roomSearch]);

  const activeFloorPlan = useMemo(
    () => floorPlans.find((fp) => fp.floor === activeView) || null,
    [floorPlans, activeView]
  );

  // Route segment coordinates on the currently viewed floor / outdoor graph
  const activePathSegmentsOnView = useMemo(() => {
    if (!route?.pathNodeIds || route.pathNodeIds.length < 2) return [];
    const segs: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    for (let i = 0; i < route.pathNodeIds.length - 1; i++) {
      const a = nodeById.get(route.pathNodeIds[i]);
      const b = nodeById.get(route.pathNodeIds[i + 1]);
      if (!a || !b) continue;
      const aFloor = a.floor ?? 0;
      const bFloor = b.floor ?? 0;
      if (aFloor === activeView && bFloor === activeView) {
        segs.push({
          x1: a.coords.x,
          y1: a.coords.y,
          x2: b.coords.x,
          y2: b.coords.y,
        });
      }
    }
    return segs;
  }, [route, nodeById, activeView]);

  const activeNodeSet = useMemo(
    () => new Set(route?.pathNodeIds || []),
    [route]
  );

  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) || null : null;

  const floorsInRoute = useMemo(() => {
    if (!route?.pathNodeIds) return [];
    const seen: number[] = [];
    for (const id of route.pathNodeIds) {
      const fl = nodeById.get(id)?.floor ?? 0;
      if (!seen.includes(fl)) seen.push(fl);
    }
    return seen;
  }, [route, nodeById]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
      {/* Top Controls & Floor Tabs */}
      <div className="cm-card-sm">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.65rem",
            flexWrap: "wrap",
            marginBottom: "0.75rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
            <Compass size={17} style={{ color: "var(--accent)" }} />
            <strong style={{ fontSize: "0.92rem" }}>Campus &amp; Floor Plans</strong>
          </div>
          <div style={{ display: "flex", gap: "0.35rem" }}>
            <button
              type="button"
              className={`cm-btn ${lang === "te" ? "cm-btn-primary" : ""}`}
              style={{ height: "30px", fontSize: "0.72rem" }}
              onClick={() => setLang("te")}
            >
              తెలుగు
            </button>
            <button
              type="button"
              className={`cm-btn ${lang === "en" ? "cm-btn-primary" : ""}`}
              style={{ height: "30px", fontSize: "0.72rem" }}
              onClick={() => setLang("en")}
            >
              English
            </button>
          </div>
        </div>

        {/* Floor Switcher Tabs */}
        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
          <button
            type="button"
            className={`cm-btn ${activeView === 0 ? "cm-btn-primary" : ""}`}
            style={{ height: "32px", fontSize: "0.75rem" }}
            onClick={() => setActiveView(0)}
          >
            Outdoor Campus
          </button>
          {floorPlans.map((fp) => (
            <button
              key={fp.floor}
              type="button"
              className={`cm-btn ${activeView === fp.floor ? "cm-btn-primary" : ""}`}
              style={{ height: "32px", fontSize: "0.75rem" }}
              onClick={() => setActiveView(fp.floor)}
            >
              <Layers size={13} /> {fp.shortTitle}
            </button>
          ))}
        </div>

        {/* Room / Lab Quick Search */}
        <div style={{ position: "relative", marginBottom: "0.65rem" }}>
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
            placeholder="Find room or lab (e.g. A-23, D-32, Library, Mark Zuckerberg, Drawing Hall)…"
            value={roomSearch}
            onChange={(e) => setRoomSearch(e.target.value)}
          />
          {searchMatches.length > 0 && (
            <div
              style={{
                marginTop: "0.35rem",
                display: "flex",
                flexWrap: "wrap",
                gap: "0.35rem",
              }}
            >
              {searchMatches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="prompt-chip"
                  onClick={() => {
                    setRoomSearch("");
                    setSelectedNodeId(m.id);
                    setToId(m.id);
                    setActiveView(m.floor ?? 0);
                    calculatePath(fromId, m.id);
                  }}
                >
                  {m.roomCode ? `${m.roomCode} • ` : ""}
                  {m.name.split(" (")[0]} ({m.floor ? `F${m.floor}` : "Campus"})
                </button>
              ))}
            </div>
          )}
        </div>

        {/* From / To Selectors */}
        <div className="cm-nav-form-grid">
          <select
            aria-label="Starting campus location"
            className="cm-select"
            style={{ height: "38px", fontSize: "0.8rem" }}
            value={fromId}
            onChange={(e) => setFromId(e.target.value)}
          >
            {groupedNodes.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.items.map((n) => (
                  <option key={n.id} value={n.id}>
                    From: {n.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          <select
            aria-label="Destination campus location"
            className="cm-select"
            style={{ height: "38px", fontSize: "0.8rem" }}
            value={toId}
            onChange={(e) => setToId(e.target.value)}
          >
            {groupedNodes.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.items.map((n) => (
                  <option key={n.id} value={n.id}>
                    To: {n.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          <button
            type="button"
            className="cm-btn cm-btn-primary"
            style={{ height: "38px" }}
            onClick={() => calculatePath()}
          >
            <Navigation size={14} /> Route
          </button>
        </div>
      </div>

      {/* Multi-floor route jump pills if path spans multiple floors */}
      {floorsInRoute.length > 1 && (
        <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
          <span style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-muted)" }}>
            Route Floors:
          </span>
          {floorsInRoute.map((fl) => (
            <button
              key={fl}
              type="button"
              className={`cm-btn ${activeView === fl ? "cm-btn-teal" : ""}`}
              style={{ height: "28px", fontSize: "0.72rem" }}
              onClick={() => setActiveView(fl)}
            >
              {fl === 0 ? "Outdoor Campus" : `${fl}th Floor`.replace("2th", "2nd").replace("3th", "3rd")}
            </button>
          ))}
        </div>
      )}

      {/* Visual Blueprint Canvas */}
      <div
        style={{
          background: "var(--bg)",
          border: "1px solid var(--border)",
          borderRadius: "14px",
          padding: "0.45rem",
          overflow: "hidden",
        }}
      >
        {activeFloorPlan ? (
          <svg
            viewBox="0 0 900 610"
            style={{ width: "100%", height: "auto", display: "block" }}
            role="img"
            aria-label={activeFloorPlan.title}
          >
            {/* Architectural Backdrop (Riso Cream Paper Blueprint) */}
            <rect width="900" height="610" rx="12" fill="#efeadd" stroke="#6b4fa0" strokeWidth="3" />

            {/* Header Stamp */}
            <text x="640" y="34" fill="#453075" fontSize="14" fontWeight="800" letterSpacing="0.06em">
              VIIT • {activeFloorPlan.shortTitle.toUpperCase()}
            </text>
            <text x="450" y="588" textAnchor="middle" fill="#453075" fontSize="16" fontWeight="800" letterSpacing="0.08em">
              {activeFloorPlan.title}
            </text>

            {/* Wing Titles matching physical wall board */}
            <text x="155" y="385" fill="#59418c" fontSize="11" fontWeight="800" transform="rotate(-45 155 385)">
              AAKASH BLOCK
            </text>
            <text x="128" y="216" fill="#59418c" fontSize="11" fontWeight="800" transform="rotate(45 128 216)">
              VAYU BLOCK
            </text>
            <text x="735" y="216" fill="#59418c" fontSize="11" fontWeight="800" transform="rotate(-45 735 216)">
              VARUN BLOCK
            </text>
            <text x="732" y="378" fill="#59418c" fontSize="11" fontWeight="800" transform="rotate(45 732 378)">
              AGNI BLOCK
            </text>
            <text x="316" y="346" fill="#7862a4" fontSize="6.5" fontWeight="700">OPEN TO SKY</text>
            <text x="546" y="346" fill="#7862a4" fontSize="6.5" fontWeight="700">OPEN TO SKY</text>

            {/* Central Open-to-Sky Courtyard */}
            <polygon
              points="440,192 460,192 555,287 450,392 345,287"
              fill="#fcfaf3"
              stroke="#6b4fa0"
              strokeWidth="2.2"
            />
            <text x="450" y="294" textAnchor="middle" fill="#453075" fontSize="13" fontWeight="800">
              COURT YARD
            </text>
            <text x="450" y="311" textAnchor="middle" fill="#7862a4" fontSize="10" fontWeight="700">
              OPEN TO SKY
            </text>
            <text x="385" y="268" textAnchor="middle" fill="#59418c" fontSize="10" fontWeight="700" transform="rotate(-45 385 268)">
              PRUDHVI BLOCK
            </text>
            <text x="515" y="268" textAnchor="middle" fill="#59418c" fontSize="10" fontWeight="700" transform="rotate(45 515 268)">
              TEJA BLOCK
            </text>
            <text x="450" y="378" textAnchor="middle" fill="#453075" fontSize="11" fontWeight="800">
              G - BLOCK
            </text>

            {/* Corridor Walkways */}
            {activeFloorPlan.corridorSegments.map((seg, i) => (
              <line
                key={i}
                x1={seg.x1}
                y1={seg.y1}
                x2={seg.x2}
                y2={seg.y2}
                stroke="rgba(107, 79, 160, 0.2)"
                strokeWidth="16"
                strokeLinecap="round"
              />
            ))}

            {/* Rooms & Junction Halls */}
            {activeFloorPlan.rooms.map((room) => {
              const isStart = route?.fromNode?.id === room.nodeId;
              const isEnd = route?.toNode?.id === room.nodeId;
              const isSelected = selectedNodeId === room.nodeId;
              const onPath = activeNodeSet.has(room.nodeId);
              const stroke = isEnd
                ? "#c4375b"
                : isStart
                  ? "#247a54"
                  : isSelected
                    ? "#453075"
                    : onPath
                      ? "#6b4fa0"
                      : "#453075";
              const strokeWidth = isEnd || isStart || isSelected ? 3.2 : 1.5;

              return (
                <g
                  key={room.nodeId}
                  style={{ cursor: "pointer" }}
                  onClick={() => {
                    setSelectedNodeId(room.nodeId);
                    setToId(room.nodeId);
                    calculatePath(fromId, room.nodeId);
                  }}
                >
                  <title>{`${room.roomCode} — ${room.label} (${room.wing})`}</title>
                  {room.type === "path" ? (
                    <path
                      d={room.d}
                      fill={room.color}
                      fillOpacity={isEnd || isStart || isSelected ? 0.96 : 0.84}
                      stroke={stroke}
                      strokeWidth={strokeWidth}
                    />
                  ) : (
                    <polygon
                      points={room.points}
                      fill={room.color}
                      fillOpacity={isEnd || isStart || isSelected ? 0.96 : 0.84}
                      stroke={stroke}
                      strokeWidth={strokeWidth}
                    />
                  )}

                  {/* Main Room Label (skip full label if G Block has subLabels) */}
                  {!room.subLabels ? (
                    <g
                      transform={
                        room.labelRotate
                          ? `rotate(${room.labelRotate} ${room.labelX} ${room.labelY})`
                          : undefined
                      }
                    >
                      <text
                        x={room.labelX}
                        y={room.labelY - 4}
                        textAnchor="middle"
                        fill="#0b0f19"
                        fontSize={room.roomCode.length > 6 ? "6.8" : "8.4"}
                        fontWeight="800"
                      >
                        {room.roomCode}
                      </text>
                      <text
                        x={room.labelX}
                        y={room.labelY + 5}
                        textAnchor="middle"
                        fill="#0f172a"
                        fontSize="5.4"
                        fontWeight="700"
                      >
                        {room.label.slice(0, 14)}
                      </text>
                      {room.label.length > 14 && (
                        <text
                          x={room.labelX}
                          y={room.labelY + 12}
                          textAnchor="middle"
                          fill="#0f172a"
                          fontSize="5.1"
                          fontWeight="700"
                        >
                          {room.label.slice(14, 28)}
                        </text>
                      )}
                    </g>
                  ) : (
                    room.subLabels.map((sl, idx) => (
                      <text
                        key={idx}
                        x={sl.x}
                        y={sl.y}
                        textAnchor="middle"
                        fill="#0b0f19"
                        fontSize={idx === 0 ? "9.5" : "6.8"}
                        fontWeight="800"
                        transform={
                          sl.rotate ? `rotate(${sl.rotate} ${sl.x} ${sl.y})` : undefined
                        }
                      >
                        {sl.text}
                      </text>
                    ))
                  )}
                </g>
              );
            })}

            {/* Highlighted Shortest Path Overlay on this Floor */}
            {activePathSegmentsOnView.map((seg, i) => (
              <line
                key={i}
                x1={seg.x1}
                y1={seg.y1}
                x2={seg.x2}
                y2={seg.y2}
                stroke="#6b4fa0"
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeDasharray="8 4"
              />
            ))}

            {/* Start / End Pins on Current Floor */}
            {route?.fromNode && (route.fromNode.floor ?? 0) === activeView && (
              <g>
                <circle
                  cx={route.fromNode.coords.x}
                  cy={route.fromNode.coords.y}
                  r="9.5"
                  fill="#247a54"
                  stroke="#fcfaf3"
                  strokeWidth="2.5"
                />
                <text
                  x={route.fromNode.coords.x}
                  y={route.fromNode.coords.y + 3}
                  textAnchor="middle"
                  fill="#fcfaf3"
                  fontSize="9"
                  fontWeight="900"
                >
                  S
                </text>
              </g>
            )}
            {route?.toNode && (route.toNode.floor ?? 0) === activeView && (
              <g>
                <circle
                  cx={route.toNode.coords.x}
                  cy={route.toNode.coords.y}
                  r="10.5"
                  fill="#c4375b"
                  stroke="#fcfaf3"
                  strokeWidth="2.5"
                />
                <text
                  x={route.toNode.coords.x}
                  y={route.toNode.coords.y + 3}
                  textAnchor="middle"
                  fill="#fcfaf3"
                  fontSize="9"
                  fontWeight="900"
                >
                  D
                </text>
              </g>
            )}
          </svg>
        ) : (
          /* Outdoor Campus Graph SVG */
          <svg viewBox="0 0 800 470" style={{ width: "100%", height: "auto", display: "block" }}>
            <defs>
              <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path
                  d="M 40 0 L 0 0 0 40"
                  fill="none"
                  stroke="rgba(107, 79, 160, 0.14)"
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect width="800" height="470" fill="#efeadd" rx="10" />
            <rect width="800" height="470" fill="url(#grid)" rx="10" stroke="#6b4fa0" strokeWidth="2.5" />

            {edges
              .filter((e) => {
                const a = nodeById.get(e.from);
                const b = nodeById.get(e.to);
                return a && b && (!a.floor || a.floor === 0) && (!b.floor || b.floor === 0);
              })
              .map((e, idx) => {
                const a = nodeById.get(e.from)!;
                const b = nodeById.get(e.to)!;
                const isHighlighted = activeNodeSet.has(e.from) && activeNodeSet.has(e.to);
                return (
                  <g key={idx}>
                    <line
                      x1={a.coords.x}
                      y1={a.coords.y}
                      x2={b.coords.x}
                      y2={b.coords.y}
                      stroke={isHighlighted ? "#6b4fa0" : "rgba(107, 79, 160, 0.35)"}
                      strokeWidth={isHighlighted ? 5.5 : 2.2}
                      strokeDasharray={isHighlighted ? undefined : "5 5"}
                    />
                  </g>
                );
              })}

            {outdoorNodes.map((n) => {
              const isStart = route?.fromNode?.id === n.id;
              const isEnd = route?.toNode?.id === n.id;
              const onPath = activeNodeSet.has(n.id);
              const fill = isStart
                ? "#247a54"
                : isEnd
                  ? "#c4375b"
                  : onPath
                    ? "#6b4fa0"
                    : "#fcfaf3";
              return (
                <g
                  key={n.id}
                  style={{ cursor: "pointer" }}
                  onClick={() => {
                    setSelectedNodeId(n.id);
                    setToId(n.id);
                    calculatePath(fromId, n.id);
                  }}
                >
                  <circle
                    cx={n.coords.x}
                    cy={n.coords.y}
                    r={isStart || isEnd ? 15 : 11}
                    fill={fill}
                    stroke="#6b4fa0"
                    strokeWidth={2.5}
                  />
                  <text
                    x={n.coords.x}
                    y={n.coords.y + 27}
                    textAnchor="middle"
                    fill="#453075"
                    fontSize="11"
                    fontWeight="700"
                  >
                    {n.name.split(" (")[0]}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {/* Selected Room Quick Action Strip */}
      {selectedNode && (
        <div
          className="cm-card-sm"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.65rem",
            flexWrap: "wrap",
          }}
        >
          <div>
            <strong style={{ fontSize: "0.86rem" }}>{selectedNode.name}</strong>
            <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
              {selectedNode.floorInfo || "Campus Landmark"}
            </div>
          </div>
          <div style={{ display: "flex", gap: "0.4rem" }}>
            <button
              type="button"
              className="cm-btn"
              style={{ height: "30px", fontSize: "0.74rem" }}
              onClick={() => {
                setFromId(selectedNode.id);
                calculatePath(selectedNode.id, toId);
              }}
            >
              Set as Start
            </button>
            <button
              type="button"
              className="cm-btn cm-btn-primary"
              style={{ height: "30px", fontSize: "0.74rem" }}
              onClick={() => {
                setToId(selectedNode.id);
                calculatePath(fromId, selectedNode.id);
              }}
            >
              Navigate Here
            </button>
          </div>
        </div>
      )}

      {/* Turn-by-Turn Multi-Floor Directions */}
      {route && route.found && (
        <div className="cm-card-sm">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "0.65rem",
              flexWrap: "wrap",
              gap: "0.5rem",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
              <MapPin size={15} style={{ color: "var(--accent)" }} />
              <strong style={{ fontSize: "0.84rem" }}>
                {route.fromNode?.name} → {route.toNode?.name}
              </strong>
            </div>
            <span className="cm-pill teal">
              {route.sameLocation ? "Same location" : "Direct Route"}
            </span>
          </div>

          {route.sameLocation ? (
            <p style={{ fontSize: "0.84rem", color: "var(--safe)" }}>
              {lang === "te"
                ? `మీరు ఇప్పటికే ${route.toNode?.teName || route.toNode?.name} దగ్గరే ఉన్నారు.`
                : `You are already at ${route.toNode?.name}.`}
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              {route.steps.map((s, idx) => (
                <div
                  key={idx}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "0.6rem",
                    padding: "0.5rem 0.65rem",
                    borderRadius: "10px",
                    background: "var(--surface)",
                    border: "1.5px solid var(--border-subtle)",
                  }}
                >
                  <span
                    style={{
                      flexShrink: 0,
                      width: "22px",
                      height: "22px",
                      display: "grid",
                      placeItems: "center",
                      fontSize: "0.72rem",
                      fontWeight: 800,
                      borderRadius: "999px",
                      background: "var(--accent)",
                      color: "var(--accent-ink)",
                    }}
                  >
                    {idx + 1}
                  </span>
                  <span style={{ fontSize: "0.84rem", color: "var(--text)", lineHeight: 1.45 }}>
                    {lang === "te" ? s.instructionTe : s.instructionEn}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
