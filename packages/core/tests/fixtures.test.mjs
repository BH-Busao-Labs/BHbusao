import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planJourney } from "../dist/index.js";

// Shared fixture used by TypeScript, Kotlin and Swift implementations.
const fx = JSON.parse(readFileSync(new URL("../../../tests/fixtures/planner-fixtures.json", import.meta.url), "utf8"));
const provider = {
  stopCoords: () => new Map(),
  connectionsFrom: (stop, after, max) => fx.connections.filter((c) => c.fromStop === stop && c.dep >= after && c.dep <= max).sort((a, b) => a.dep - b.dep),
  tripConnections: (tripId, minDep) => fx.connections.filter((c) => c.tripId === tripId && c.dep >= minDep).sort((a, b) => a.dep - b.dep),
};
for (const c of fx.cases) {
  const got = planJourney(provider, {
    origin: c.origin, destination: c.destination, departureSec: c.departureSec,
    maxRides: c.maxRides, windowSec: c.windowSec, maxWaitSec: c.maxWaitSec, transferBufferSec: c.transferBufferSec,
  });
  assert.equal(got?.arrivalSec ?? null, c.expectedArrivalSec, `arrival for ${c.name}`);
  assert.deepEqual(got?.legs ?? [], c.expectedLegs, `legs for ${c.name}`);
  assert.equal(got?.transfers ?? 0, c.expectedTransfers, `transfers for ${c.name}`);
}
console.log("shared fixture tests passed");
