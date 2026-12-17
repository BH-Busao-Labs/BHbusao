// Time-dependent A* journey planner over GTFS connections.
// Pure domain logic: data access is supplied via PlannerProvider so Web,
// desktop, Android and iOS can reuse the same rules with their own storage.

export interface PlannerConnection {
  tripId: string;
  fromStop: string;
  toStop: string;
  dep: number; // seconds since service-day start (may exceed 86400)
  arr: number;
}

export interface PlannerProvider {
  /** Coordinates for admissible heuristic (optional: omit to disable). */
  stopCoords(): Map<string, { lat: number; lon: number }>;
  /** Connections departing a stop with dep in [afterSec, maxDepSec], ascending by dep. */
  connectionsFrom(stop: string, afterSec: number, maxDepSec: number): Iterable<PlannerConnection>;
  /** Remaining connections of a trip with dep >= minDep, ascending by dep. */
  tripConnections(tripId: string, minDep: number): Iterable<PlannerConnection>;
}

export interface PlanOptions {
  origin: string;
  destination: string;
  departureSec: number;
  maxRides?: number;
  windowSec?: number;
  maxWaitSec?: number;
  transferBufferSec?: number;
  destinationCoords?: { lat: number; lon: number };
  /** Admissible speed bound in m/s for the A* heuristic (default 15). */
  vmaxMps?: number;
}

export interface PlannedLeg {
  tripId: string;
  boardStop: string;
  alightStop: string;
  dep: number;
  arr: number;
}

export interface PlannedJourney {
  legs: PlannedLeg[];
  arrivalSec: number;
  rides: number;
  transfers: number;
}

const EARTH_R = 6371000;
function haversine(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.sqrt(s));
}

class MinHeap<T extends { f: number }> {
  private a: T[] = [];
  push(x: T) {
    const a = this.a; a.push(x); let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= x.f) break; a[i] = a[p]; i = p; }
    a[i] = x;
  }
  pop(): T | undefined {
    const a = this.a; if (a.length === 0) return undefined;
    const top = a[0]; const last = a.pop()!;
    if (a.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1; if (c >= a.length) break;
        if (c + 1 < a.length && a[c + 1].f < a[c].f) c++;
        if (a[c].f >= last.f) break;
        a[i] = a[c]; i = c;
      }
      a[i] = last;
    }
    return top;
  }
  get size() { return this.a.length; }
}

/**
 * Finds the earliest-arrival journey. Deterministic; only uses connections
 * supplied by the provider (never invents rides or times).
 */
export function planJourney(provider: PlannerProvider, opts: PlanOptions): PlannedJourney | null {
  const maxRides = opts.maxRides ?? 4;
  const windowEnd = opts.departureSec + (opts.windowSec ?? 4 * 3600);
  const maxWait = opts.maxWaitSec ?? 3600;
  const buffer = opts.transferBufferSec ?? 120;
  const vmax = opts.vmaxMps ?? 15;
  const coords = provider.stopCoords();
  const destCoord = opts.destinationCoords ?? coords.get(opts.destination);
  const h = (stop: string): number => {
    if (!destCoord) return 0;
    const c = coords.get(stop);
    return c ? haversine(c, destCoord) / vmax : 0;
  };

  // Multi-label per (stop, rides): with maxWait the boarding window is
  // [t + buffer, t + maxWait], so a later arrival can catch departures an
  // earlier one cannot and vice versa. The only safe dominance is when the
  // earlier label's window already reaches windowEnd.
  interface Label { t: number; key: string }
  interface QState { stop: string; t: number; rides: number; key: string; f: number }
  const labels = new Map<string, Label[]>();
  const parent = new Map<string, { from: string; leg: PlannedLeg }>();
  const expanded = new Set<string>();
  const heap = new MinHeap<QState>();
  let labelSeq = 0;

  const addLabel = (stop: string, t: number, rides: number, fromKey: string | null, leg: PlannedLeg | null) => {
    const group = `${stop}|${rides}`;
    const list = labels.get(group);
    if (list) {
      for (const l of list) {
        if (l.t === t) return; // identical arrival: same future
        if (l.t <= t && l.t + maxWait >= windowEnd) return; // dominated only near windowEnd
      }
    }
    const key = `${group}#${labelSeq++}`;
    labels.set(group, list ? [...list, { t, key }] : [{ t, key }]);
    if (fromKey && leg) parent.set(key, { from: fromKey, leg });
    heap.push({ stop, t, rides, key, f: t + h(stop) });
  };

  addLabel(opts.origin, opts.departureSec, 0, null, null);
  let found: QState | null = null;

  while (heap.size) {
    const st = heap.pop()!;
    const live = labels.get(`${st.stop}|${st.rides}`);
    if (!live || !live.some((l) => l.key === st.key)) continue; // stale entry
    // f is ordered by t + h (h >= 0): never break on t, a later entry may still be valid.
    if (st.t > windowEnd) continue;
    if (st.stop === opts.destination) { found = st; break; }
    if (st.rides >= maxRides) continue;

    const firstBoard = st.rides === 0 && st.t === opts.departureSec;
    const boardAfter = firstBoard ? st.t : st.t + buffer;
    const maxDep = Math.min(windowEnd, st.t + maxWait);
    for (const c of provider.connectionsFrom(st.stop, boardAfter, maxDep)) {
      if (expanded.has(`${c.tripId}|${st.key}`)) continue;
      expanded.add(`${c.tripId}|${st.key}`);
      let expected = c.fromStop;
      for (const leg of provider.tripConnections(c.tripId, c.dep)) {
        if (leg.fromStop !== expected) break; // discontinuous sequence: never invent a jump
        expected = leg.toStop;
        if (leg.arr > windowEnd) break;
        addLabel(leg.toStop, leg.arr, st.rides + 1, st.key, {
          tripId: c.tripId, boardStop: st.stop, alightStop: leg.toStop, dep: c.dep, arr: leg.arr,
        });
      }
    }
  }
  if (!found) return null;

  const legs: PlannedLeg[] = [];
  let curKey: string | null = found.key;
  const seen = new Set<string>();
  while (curKey && parent.has(curKey) && !seen.has(curKey)) {
    seen.add(curKey);
    const p: { from: string; leg: PlannedLeg } = parent.get(curKey)!;
    legs.unshift(p.leg);
    curKey = p.from;
  }
  // Merge consecutive connections of the same trip into a single ride.
  const merged: PlannedLeg[] = [];
  for (const l of legs) {
    const last = merged[merged.length - 1];
    if (last && last.tripId === l.tripId) { last.alightStop = l.alightStop; last.arr = l.arr; }
    else merged.push({ ...l });
  }
  return { legs: merged, arrivalSec: found.t, rides: found.rides, transfers: Math.max(0, merged.length - 1) };
}
