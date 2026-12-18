// Generates deterministic, seeded random planner cases into the shared fixture.
// Expectations come from an independent exhaustive reference (not from planJourney);
// planJourney is only used to cross-check that the reference and the planner agree.
//
// Usage: node scripts/generate-planner-random-cases.mjs [seed] [caseCount]
// Requires @bhbusao/core built (packages/core/dist).
import { readFileSync, writeFileSync } from "node:fs";
import { planJourney } from "../packages/core/dist/index.js";

const fixtureUrl = new URL("../tests/fixtures/planner-fixtures.json", import.meta.url);
const SEED = Number(process.argv[2] ?? 20261218);
const CASE_COUNT = Number(process.argv[3] ?? 6);
const TRIP_PREFIX = "RND";

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(SEED);
const int = (min, max) => min + Math.floor(rnd() * (max - min + 1));
const pick = (arr) => arr[int(0, arr.length - 1)];

// --- deterministic random network -------------------------------------------------
const stops = Array.from({ length: 6 }, (_, i) => `R${i}`);
const generated = [];
for (let trip = 0; trip < 7; trip++) {
  const tripId = `${TRIP_PREFIX}${trip}`;
  let time = 36000 + int(0, 1800);
  let stop = pick(stops);
  const used = new Set([stop]);
  const len = int(2, 4);
  for (let k = 0; k < len; k++) {
    let next = pick(stops);
    let guard = 0;
    while (used.has(next) && guard++ < 20) next = pick(stops);
    if (used.has(next)) break;
    used.add(next);
    const dep = time;
    const arr = dep + int(120, 900);
    generated.push({ tripId, fromStop: stop, toStop: next, dep, arr });
    stop = next;
    time = arr + int(60, 600);
  }
}

// --- independent exhaustive reference ---------------------------------------------
function exhaustive(connections, opts) {
  const maxRides = opts.maxRides;
  const buffer = opts.transferBufferSec;
  const maxWait = opts.maxWaitSec;
  const windowEnd = opts.departureSec + opts.windowSec;
  let best = null;
  const byTrip = new Map();
  for (const c of connections) {
    if (!byTrip.has(c.tripId)) byTrip.set(c.tripId, []);
    byTrip.get(c.tripId).push(c);
  }
  for (const v of byTrip.values()) v.sort((a, b) => a.dep - b.dep);
  const visit = (stop, t, rides, legs) => {
    if (stop === opts.destination && t <= windowEnd && (best === null || t < best.arrivalSec)) {
      best = { arrivalSec: t, legs: [...legs] };
    }
    if (rides >= maxRides) return;
    for (const [tripId, seq] of byTrip) {
      const b = seq.findIndex(
        (c) => c.fromStop === stop && c.dep >= t + (rides > 0 ? buffer : 0) && c.dep <= Math.min(t + maxWait, windowEnd),
      );
      if (b < 0) continue;
      for (let i = b; i < seq.length; i++) {
        if (i > b && seq[i].fromStop !== seq[i - 1].toStop) break;
        if (seq[i].dep > windowEnd) break;
        const c = seq[i];
        visit(c.toStop, c.arr, rides + 1, [
          ...legs,
          { tripId, boardStop: seq[b].fromStop, alightStop: c.toStop, dep: seq[b].dep, arr: c.arr },
        ]);
      }
    }
  };
  visit(opts.origin, opts.departureSec, 0, []);
  return best;
}

// Consecutive legs of the same trip are merged by the planner (documented rule).
function mergeLegs(legs) {
  const out = [];
  for (const l of legs) {
    const prev = out[out.length - 1];
    if (prev && prev.tripId === l.tripId && prev.alightStop === l.boardStop) {
      prev.alightStop = l.alightStop;
      prev.arr = l.arr;
    } else {
      out.push({ ...l });
    }
  }
  return out;
}

// --- load fixture, generate cases, cross-check -------------------------------------
const fx = JSON.parse(readFileSync(fixtureUrl, "utf8"));
fx.connections = fx.connections.filter((c) => !c.tripId.startsWith(TRIP_PREFIX));
fx.cases = fx.cases.filter((c) => !c.name.startsWith("random-"));
const allConnections = [...fx.connections, ...generated];

const provider = {
  stopCoords: () => new Map(),
  connectionsFrom: (stop, after, max) =>
    allConnections.filter((c) => c.fromStop === stop && c.dep >= after && c.dep <= max).sort((a, b) => a.dep - b.dep),
  tripConnections: (tripId, minDep) =>
    allConnections.filter((c) => c.tripId === tripId && c.dep >= minDep).sort((a, b) => a.dep - b.dep),
};

const cases = [];
let attempts = 0;
while (cases.length < CASE_COUNT && attempts < 200) {
  attempts++;
  const opts = {
    origin: pick(stops),
    destination: pick(stops),
    departureSec: 35800 + int(0, 900),
    maxRides: int(3, 5),
    windowSec: 86400,
    maxWaitSec: pick([120, 300, 600, 1800]),
    transferBufferSec: pick([0, 60, 120, 300]),
  };
  if (opts.origin === opts.destination) continue;
  const ref = exhaustive(allConnections, opts);
  const got = planJourney(provider, opts);
  if ((ref?.arrivalSec ?? null) !== (got?.arrivalSec ?? null)) {
    throw new Error(`reference/planner arrival mismatch for ${JSON.stringify(opts)}: ref=${ref?.arrivalSec} planner=${got?.arrivalSec}`);
  }
  const refLegs = ref ? mergeLegs(ref.legs) : [];
  if (JSON.stringify(refLegs) !== JSON.stringify(got?.legs ?? [])) {
    throw new Error(`reference/planner leg mismatch for ${JSON.stringify(opts)}:\nref=${JSON.stringify(refLegs)}\ngot=${JSON.stringify(got?.legs ?? [])}`);
  }
  cases.push({
    name: `random-seed${SEED}-${cases.length}`,
    ...opts,
    expectedArrivalSec: ref?.arrivalSec ?? null,
    expectedTransfers: ref ? ref.legs.length - 1 : 0,
    expectedLegs: refLegs,
  });
}

fx.connections.push(...generated);
fx.cases.push(...cases);
writeFileSync(fixtureUrl, JSON.stringify(fx, null, 2) + "\n");
console.log(`seed ${SEED}: wrote ${cases.length} cases and ${generated.length} connections (${attempts} attempts)`);
