import assert from "node:assert/strict";
import { planCsa } from "../dist/index.js";

// Synthetic fixture (NOT real operational data): two lines meeting at stop B.
const connections = [
  // Line 1: A -> B -> C
  { tripId: "T1", fromStop: "A", toStop: "B", dep: 36000, arr: 36300 },
  { tripId: "T1", fromStop: "B", toStop: "C", dep: 36420, arr: 36900 },
  // Line 2: B -> D
  { tripId: "T2", fromStop: "B", toStop: "D", dep: 36600, arr: 37200 },
  // Late night trip: C -> D after 24:00
  { tripId: "T3", fromStop: "C", toStop: "D", dep: 87000, arr: 87600 },
];

const base = { connections, originStops: ["A"], destinationStops: ["D"], departureSec: 35900 };

const direct = planCsa(base);
assert.ok(direct, "journey must exist");
assert.equal(direct.arrivalSec, 37200);
assert.deepEqual(direct.legs.map((l) => l.tripId), ["T1", "T2"]);
assert.equal(direct.transfers, 1);

// Departing after the only trip from A: no journey (never invents one)
assert.equal(planCsa({ ...base, departureSec: 36500 }), null);

// A walking buffer at the transfer makes T2 unreachable; the planner must
// fall back to the real late-night connection instead of inventing a ride.
const buffered = planCsa({ ...base, transferBufferSec: 400 });
assert.ok(buffered);
assert.deepEqual(buffered.legs.map((l) => l.tripId), ["T1", "T3"]);
assert.equal(buffered.arrivalSec, 87600);

// Unreachable destination
assert.equal(planCsa({ ...base, destinationStops: ["Z"] }), null);

// No more than 0 transfers forces a direct trip (none here)
assert.equal(planCsa({ ...base, maxTransfers: 0, destinationStops: ["C"] })?.arrivalSec, 36900);

// Already-days times beyond 24h remain ordered correctly
const night = planCsa({ connections, originStops: ["C"], destinationStops: ["D"], departureSec: 86000 });
assert.equal(night?.arrivalSec, 87600);

console.log("csa tests passed");
