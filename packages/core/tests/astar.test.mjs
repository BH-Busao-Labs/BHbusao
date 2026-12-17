import assert from "node:assert/strict";
import { planJourney } from "../dist/index.js";

// Synthetic fixture (NOT real operational data).
const conns = [
  { tripId: "T1", fromStop: "A", toStop: "B", dep: 36000, arr: 36300 },
  { tripId: "T1", fromStop: "B", toStop: "C", dep: 36420, arr: 36900 },
  { tripId: "T2", fromStop: "A", toStop: "X", dep: 36100, arr: 36800 },
  { tripId: "T2", fromStop: "X", toStop: "D", dep: 36900, arr: 37400 },
  { tripId: "T3", fromStop: "B", toStop: "D", dep: 36600, arr: 37200 },
  { tripId: "T4", fromStop: "C", toStop: "D", dep: 87000, arr: 87600 },
  { tripId: "T5", fromStop: "C", toStop: "D", dep: 40000, arr: 40100 }, // invalid arr<dep
];

const provider = {
  stopCoords: () => new Map(),
  connectionsFrom(stop, after, max) {
    return conns.filter((c) => c.fromStop === stop && c.dep >= after && c.dep <= max).sort((a, b) => a.dep - b.dep);
  },
  tripConnections(tripId, minDep) {
    return conns.filter((c) => c.tripId === tripId && c.dep >= minDep).sort((a, b) => a.dep - b.dep);
  },
};

// Exhaustive reference: all valid journeys with up to maxRides, earliest arrival.
function reference(origin, dest, departureSec, maxRides, buffer = 0, maxWait = Infinity, list = conns) {
  let best = Infinity;
  function dfs(stop, t, rides, lastTrip) {
    if (t >= best) return;
    if (stop === dest) { best = t; return; }
    if (rides >= maxRides) return;
    for (const c of list) {
      if (c.fromStop !== stop || c.arr < c.dep) continue;
      const isSame = c.tripId === lastTrip;
      if (isSame) { if (c.dep < t) continue; }
      else {
        if (c.dep < t + (rides === 0 && t === departureSec ? 0 : buffer)) continue;
        if (c.dep > t + maxWait) continue;
      }
      for (const leg of list.filter((x) => x.tripId === c.tripId && x.dep >= c.dep)) {
        dfs(leg.toStop, leg.arr, isSame ? rides : rides + 1, c.tripId);
      }
    }
  }
  dfs(origin, departureSec, 0, null);
  return best === Infinity ? null : best;
}

const cases = [
  { origin: "A", destination: "D", departureSec: 35900 },
  { origin: "A", destination: "D", departureSec: 36200 },
  { origin: "A", destination: "D", departureSec: 37000 },
  { origin: "C", destination: "D", departureSec: 86000 },
  { origin: "A", destination: "Z", departureSec: 35900 },
];
for (const c of cases) {
  const got = planJourney(provider, { ...c, maxRides: 4, windowSec: 24 * 3600, maxWaitSec: 24 * 3600, transferBufferSec: 0 });
  const exp = reference(c.origin, c.destination, c.departureSec, 4, 0);
  assert.equal(got?.arrivalSec ?? null, exp, `case ${JSON.stringify(c)}`);
  if (got) {
    // Every returned leg must exist in the fixture and be time-feasible.
    for (const leg of got.legs) {
      assert.ok(conns.some((x) => x.tripId === leg.tripId && x.fromStop === leg.boardStop && x.dep === leg.dep));
      assert.ok(leg.arr >= leg.dep);
    }
    const merged = got.legs;
    for (let i = 1; i < merged.length; i++) assert.ok(merged[i].dep >= merged[i - 1].arr);
  }
}

// Unreachable destination returns null, never invents a route.
assert.equal(planJourney(provider, { origin: "A", destination: "Z", departureSec: 35900 }), null);

// maxWait regression: two labels at the same (stop, rides); the later long ride
// catches G while the earlier arrival already waited past maxWait.
const mw = [
  { tripId: "X", fromStop: "A", toStop: "C", dep: 36000, arr: 36010 },
  { tripId: "Y1", fromStop: "C", toStop: "B", dep: 36020, arr: 36080 },
  { tripId: "Y2", fromStop: "C", toStop: "B", dep: 36050, arr: 36700 },
  { tripId: "G", fromStop: "B", toStop: "D", dep: 36700, arr: 37000 },
];
const providerFor = (list) => ({
  stopCoords: () => new Map(),
  connectionsFrom: (stop, after, max) =>
    list.filter((c) => c.fromStop === stop && c.dep >= after && c.dep <= max).sort((a, b) => a.dep - b.dep),
  tripConnections: (tripId, minDep) =>
    list.filter((c) => c.tripId === tripId && c.dep >= minDep).sort((a, b) => a.dep - b.dep),
});
const gotMw = planJourney(providerFor(mw), {
  origin: "A", destination: "D", departureSec: 36000, maxRides: 4,
  windowSec: 86400, maxWaitSec: 60, transferBufferSec: 0,
});
assert.equal(gotMw?.arrivalSec, reference("A", "D", 36000, 4, 0, 60, mw));
assert.deepEqual(gotMw?.legs.map((l) => l.tripId), ["X", "Y2", "G"]);

// A later label is NOT dominated merely because it is within maxWait of an
// earlier one: the earlier window ended before Q, the later one still catches it.
const win = [
  { tripId: "P1", fromStop: "A", toStop: "C", dep: 36000, arr: 36300 },
  { tripId: "P2", fromStop: "A", toStop: "C", dep: 36500, arr: 37000 },
  { tripId: "Q", fromStop: "C", toStop: "D", dep: 40000, arr: 40500 },
];
const gotWin = planJourney(providerFor(win), {
  origin: "A", destination: "D", departureSec: 36000, maxRides: 4,
  windowSec: 86400, maxWaitSec: 3600, transferBufferSec: 0,
});
assert.equal(gotWin?.arrivalSec, reference("A", "D", 36000, 4, 0, 3600, win));
assert.deepEqual(gotWin?.legs.map((l) => l.tripId), ["P2", "Q"]);

console.log("astar tests passed");
