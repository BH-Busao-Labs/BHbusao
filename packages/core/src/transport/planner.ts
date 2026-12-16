import { haversineMeters } from "../geo/geo.js";
import type { TripPlan, TripAlternative, TripLeg, Line, Stop, Itinerary, Schedule } from "../domain/models.js";

export interface PlannerData {
  stops: Map<string, Stop>;
  lines: Map<string, Line>;
  itineraries: Map<string, Itinerary>; // lineId -> itinerary (simplified: one per direction)
  schedules: Schedule[];
}

export function nearestStops(data: PlannerData, p: { lat: number; lon: number }, k = 5, maxMeters = 1200): Stop[] {
  return [...data.stops.values()]
    .map((s) => ({ s, d: haversineMeters(p, { lat: s.lat, lon: s.lon }) }))
    .filter((x) => x.d <= maxMeters)
    .sort((a, b) => a.d - b.d)
    .slice(0, k)
    .map((x) => x.s);
}

// Build adjacency: for each stop, rides to next stops on same itinerary, plus walking transfers to nearby stops.
interface Edge { to: string; type: "ride" | "walk"; lineId?: string; distMeters: number; durationSec: number; }

export function buildGraph(data: PlannerData): Map<string, Edge[]> {
  const graph = new Map<string, Edge[]>();
  const add = (from: string, e: Edge) => {
    if (!graph.has(from)) graph.set(from, []);
    graph.get(from)!.push(e);
  };
  const stops = [...data.stops.values()];
  // walking transfers between stops within 400m
  for (let i = 0; i < stops.length; i++) {
    for (let j = i + 1; j < stops.length; j++) {
      const a = stops[i], b = stops[j];
      const d = haversineMeters({ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon });
      if (d <= 400) {
        const sec = Math.round(d / 1.3); // ~1.3 m/s walk
        add(a.id, { to: b.id, type: "walk", distMeters: d, durationSec: sec });
        add(b.id, { to: a.id, type: "walk", distMeters: d, durationSec: sec });
      }
    }
  }
  // rides along itineraries
  for (const it of data.itineraries.values()) {
    const seq = it.stops;
    for (let i = 0; i < seq.length - 1; i++) {
      const from = seq[i], to = seq[i + 1];
      const a = data.stops.get(from), b = data.stops.get(to);
      if (!a || !b) continue;
      const d = haversineMeters({ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon });
      // use scheduled-ish duration: distance / 5 m/s (~18 km/h) + dwell
      const sec = Math.max(30, Math.round(d / 5) + 20);
      add(from, { to, type: "ride", lineId: it.lineId, distMeters: d, durationSec: sec });
    }
  }
  return graph;
}

export function planTrip(data: PlannerData, origin: { lat: number; lon: number; label?: string }, destination: { lat: number; lon: number; label?: string }, opts?: { maxWalkMeters?: number }): TripPlan {
  const graph = buildGraph(data);
  const originStops = nearestStops(data, origin, 6);
  const destStops = new Set(nearestStops(data, destination, 6).map((s) => s.id));
  // Dijkstra with transfer penalty
  const TRANSFER_PENALTY = 300; // seconds
  const dist = new Map<string, number>();
  const prev = new Map<string, { node: string; edge: Edge } | null>();
  const pq: { id: string; cost: number }[] = [];
  // virtual origin node
  const ORIGIN = "__origin__";
  const DEST = "__dest__";
  dist.set(ORIGIN, 0);
  // connect origin to nearest stops via walk
  for (const s of originStops) {
    const d = haversineMeters(origin, { lat: s.lat, lon: s.lon });
    const sec = Math.round(d / 1.3);
    if (!graph.has(ORIGIN)) graph.set(ORIGIN, []);
    graph.get(ORIGIN)!.push({ to: s.id, type: "walk", distMeters: d, durationSec: sec });
  }
  // connect dest stops to virtual dest
  for (const s of data.stops.values()) {
    if (destStops.has(s.id)) {
      if (!graph.has(s.id)) graph.set(s.id, []);
      graph.get(s.id)!.push({ to: DEST, type: "walk", distMeters: 0, durationSec: 0 });
    }
  }
  graph.set(DEST, []);
  dist.set(DEST, Infinity);
  // simple Dijkstra
  const visited = new Set<string>();
  pq.push({ id: ORIGIN, cost: 0 });
  dist.set(ORIGIN, 0);
  while (pq.length) {
    pq.sort((a, b) => a.cost - b.cost);
    const { id: u } = pq.shift()!;
    if (visited.has(u)) continue;
    visited.add(u);
    if (u === DEST) break;
    for (const e of graph.get(u) ?? []) {
      // transfer penalty: if switching from ride to ride different line, add penalty
      let extra = e.durationSec;
      const curLine = prev.get(u)?.edge?.lineId;
      if (e.type === "ride" && curLine && e.lineId && curLine !== e.lineId) extra += TRANSFER_PENALTY;
      const nd = (dist.get(u) ?? Infinity) + extra;
      if (nd < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, nd);
        prev.set(e.to, { node: u, edge: e });
        pq.push({ id: e.to, cost: nd });
      }
    }
  }
  // reconstruct
  const alt: TripAlternative = { id: "alt-1", legs: [], totalDurationSeconds: dist.get(DEST) ?? 0, walkMeters: 0, transfers: 0, confidence: 0.6 };
  const path: { node: string; edge: Edge }[] = [];
  let cur: string | undefined = DEST;
  while (cur && cur !== ORIGIN) {
    const p = prev.get(cur);
    if (!p) break;
    path.unshift({ node: cur, edge: p.edge });
    cur = p.node;
  }
  // build legs, merging consecutive rides on same line? keep simple
  let walkMeters = 0, transfers = 0;
  let lastLine: string | undefined;
  for (const step of path) {
    const e = step.edge;
    if (e.type === "walk") {
      // skip virtual origin/dest zero walks? keep
      if (e.distMeters > 0) {
        const fromNode = prev.get(step.node)?.node ?? ORIGIN;
        // need coordinates; we'll fill from stops map
        const fromStop = data.stops.get(fromNode === ORIGIN ? "" : fromNode);
        alt.legs.push({
          type: "walk",
          from: fromStop ? { lat: fromStop.lat, lon: fromStop.lon } : origin,
          to: data.stops.get(step.node) ? { lat: data.stops.get(step.node)!.lat, lon: data.stops.get(step.node)!.lon } : destination,
          distanceMeters: e.distMeters,
          durationSeconds: e.durationSec,
        });
        walkMeters += e.distMeters;
      }
    } else {
      const line = e.lineId ? data.lines.get(e.lineId) : undefined;
      if (lastLine && lastLine !== e.lineId) transfers++;
      lastLine = e.lineId;
      const fromId = path.find((x) => x.node === step.node) ? "" : "";
      alt.legs.push({
        type: "ride",
        lineId: e.lineId,
        fromStopId: undefined,
        toStopId: step.node === DEST ? undefined : step.node,
        from: origin,
        to: destination,
        distanceMeters: e.distMeters,
        durationSeconds: e.durationSec,
      });
    }
  }
  // fix coordinates for ride legs using stops along path - simplified: leave as is
  alt.walkMeters = walkMeters;
  alt.transfers = transfers;
  return { id: `trip-${Date.now()}`, origin, destination, alternatives: [alt], computedAt: Date.now() };
}
