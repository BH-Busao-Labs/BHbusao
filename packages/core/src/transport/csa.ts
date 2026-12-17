// Connection Scan Algorithm (CSA) for earliest-arrival journey planning
// over GTFS-derived connections. Connections are expressed in seconds since
// the start of the service day and may exceed 86400 (times after 24:00).

export interface Connection {
  tripId: string;
  fromStop: string;
  toStop: string;
  dep: number; // seconds since service day start
  arr: number;
}

export interface CsaQuery {
  connections: Connection[];
  originStops: string[];
  destinationStops: string[];
  departureSec: number;
  maxTransfers?: number;
  /** Extra seconds needed to walk between two distinct stops when changing. */
  transferBufferSec?: number;
  /** Set when connections are already ordered by departure (streaming input). */
  preSorted?: boolean;
}

export interface CsaLeg {
  tripId: string;
  fromStop: string;
  toStop: string;
  dep: number;
  arr: number;
}

export interface CsaJourney {
  legs: CsaLeg[];
  arrivalSec: number;
  transfers: number;
}

/**
 * Earliest-arrival journey. Returns null when the destination is unreachable.
 * Deterministic for a given input; never invents connections.
 */
export function planCsa(query: CsaQuery): CsaJourney | null {
  const maxTransfers = query.maxTransfers ?? 4;
  const buffer = query.transferBufferSec ?? 0;
  const conns = query.preSorted
    ? query.connections
    : [...query.connections].sort((a, b) => a.dep - b.dep || a.arr - b.arr);

  const arrival = new Map<string, number>();
  const transfers = new Map<string, number>();
  const parent = new Map<string, { connection: Connection; previousStop: string }>();
  const tripBoarded = new Map<string, number>(); // tripId -> transfers count at boarding

  for (const s of query.originStops) {
    arrival.set(s, query.departureSec);
    transfers.set(s, 0);
  }

  for (const c of conns) {
    const atFrom = arrival.get(c.fromStop);
    if (atFrom === undefined) continue;
    if (c.dep < atFrom) continue;

    const onTrip = tripBoarded.get(c.tripId);
    let t: number;
    if (onTrip !== undefined) {
      t = onTrip; // continuing the same trip: no new transfer
    } else {
      t = (transfers.get(c.fromStop) ?? 0) + (parent.has(c.fromStop) ? 1 : 0);
      if (t > maxTransfers) continue;
      // Walking buffer applies only when changing vehicles, not when
      // boarding the first vehicle at the origin.
      if (parent.has(c.fromStop) && c.dep < atFrom + buffer) continue;
    }

    const current = arrival.get(c.toStop);
    if (current === undefined || c.arr < current) {
      arrival.set(c.toStop, c.arr);
      transfers.set(c.toStop, t);
      if (onTrip === undefined) tripBoarded.set(c.tripId, t);
      parent.set(c.toStop, { connection: c, previousStop: c.fromStop });
    }
  }

  let bestStop: string | null = null;
  let bestArr = Infinity;
  for (const s of query.destinationStops) {
    const a = arrival.get(s);
    if (a !== undefined && a < bestArr) { bestArr = a; bestStop = s; }
  }
  if (!bestStop) return null;

  const legs: CsaLeg[] = [];
  let cur: string | undefined = bestStop;
  const seen = new Set<string>();
  while (cur && parent.has(cur) && !seen.has(cur)) {
    seen.add(cur);
    const p: { connection: Connection; previousStop: string } = parent.get(cur)!;
    legs.unshift({ tripId: p.connection.tripId, fromStop: p.connection.fromStop, toStop: p.connection.toStop, dep: p.connection.dep, arr: p.connection.arr });
    cur = p.previousStop;
    if (cur && query.originStops.includes(cur)) break;
  }
  // Merge consecutive connections of the same trip into a single ride leg.
  const merged: CsaLeg[] = [];
  for (const leg of legs) {
    const last = merged[merged.length - 1];
    if (last && last.tripId === leg.tripId) {
      last.toStop = leg.toStop;
      last.arr = leg.arr;
    } else {
      merged.push({ ...leg });
    }
  }
  return { legs: merged, arrivalSec: bestArr, transfers: Math.max(0, merged.length - 1) };
}
