import assert from "node:assert/strict";
import { activeServicesOn, buildConnections } from "../dist/index.js";

// Fixture (NOT real operational data), shaped like GTFS calendar files.
const calendar = [
  { service_id: "WEEKDAY", monday: "1", tuesday: "1", wednesday: "1", thursday: "1", friday: "1", saturday: "0", sunday: "0", start_date: "20261201", end_date: "20261231" },
  { service_id: "SAT", monday: "0", tuesday: "0", wednesday: "0", thursday: "0", friday: "0", saturday: "1", sunday: "0", start_date: "20261201", end_date: "20261231" },
];
const exceptions = [
  { service_id: "WEEKDAY", date: "20261225", exception_type: "2" }, // holiday removal
  { service_id: "SAT", date: "20261225", exception_type: "1" }, // holiday addition
];

// 2026-12-16 is a Wednesday.
assert.deepEqual([...activeServicesOn("20261216", calendar, exceptions)], ["WEEKDAY"]);
// Saturday
assert.deepEqual([...activeServicesOn("20261219", calendar, exceptions)], ["SAT"]);
// Christmas: weekday removed, saturday service added
assert.deepEqual([...activeServicesOn("20261225", calendar, exceptions)].sort(), ["SAT"]);
// Outside validity
assert.equal(activeServicesOn("20270101", calendar, exceptions).size, 0);

const trips = [
  { trip_id: "T1", service_id: "WEEKDAY" },
  { trip_id: "T2", service_id: "SAT" },
];
const stopTimes = [
  { trip_id: "T1", stop_id: "A", stop_sequence: 1, arrival_time: "10:00:00", departure_time: "10:00:00" },
  { trip_id: "T1", stop_id: "B", stop_sequence: 2, arrival_time: "10:10:00", departure_time: "10:12:00" },
  { trip_id: "T1", stop_id: "C", stop_sequence: 3, arrival_time: "25:30:00", departure_time: "25:35:00" }, // after 24h
  { trip_id: "T2", stop_id: "A", stop_sequence: 1, arrival_time: "", departure_time: "" }, // missing times
  { trip_id: "T2", stop_id: "B", stop_sequence: 2, arrival_time: "11:00:00", departure_time: "11:00:00" },
];

const weekday = buildConnections(trips, stopTimes, new Set(["WEEKDAY"]));
assert.equal(weekday.length, 2);
assert.equal(weekday[0].fromStop, "A");
assert.equal(weekday[1].toStop, "C");
assert.equal(weekday[1].dep, 10 * 3600 + 12 * 60);
assert.equal(weekday[1].arr, 25 * 3600 + 30 * 60);

// Saturday service has a missing time: the invalid connection is dropped, not invented.
const sat = buildConnections(trips, stopTimes, new Set(["SAT"]));
assert.equal(sat.length, 0);

console.log("calendar tests passed");
