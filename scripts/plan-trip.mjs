#!/usr/bin/env node
// Plans a journey over the official GTFS SQLite database using the shared CSA core.
// Usage: node --experimental-sqlite scripts/plan-trip.mjs <db.sqlite> <YYYYMMDD> <HH:MM> <originStopId> <destStopId>
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { activeServicesOn } from "../packages/core/dist/transport/calendar.js";
import { planCsa } from "../packages/core/dist/transport/csa.js";
import { parseCsv } from "../packages/core/dist/data/gtfs.js";
import { parseCalendar, parseCalendarDates } from "../packages/core/dist/data/gtfsImport.js";

const [dbPath, date, hhmm, origin, dest] = process.argv.slice(2);
if (!dbPath || !date || !hhmm || !origin || !dest) {
  console.error("usage: node --experimental-sqlite scripts/plan-trip.mjs <db.sqlite> <YYYYMMDD> <HH:MM> <originStopId> <destStopId>");
  process.exit(2);
}
const [h, m] = hhmm.split(":").map(Number);
const departureSec = h * 3600 + m * 60;

const db = new DatabaseSync(dbPath);
const calendar = parseCalendar("service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n" +
  db.prepare("SELECT service_id,mon,tue,wed,thu,fri,sat,sun,start,end FROM calendar").all()
    .map((c) => [c.service_id, c.mon, c.tue, c.wed, c.thu, c.fri, c.sat, c.sun, c.start, c.end].join(",")).join("\n"));
const exceptions = parseCalendarDates("service_id,date,exception_type\n" +
  db.prepare("SELECT service_id,date,exception FROM calendar_dates").all()
    .map((e) => [e.service_id, e.date, e.exception].join(",")).join("\n"));

const active = activeServicesOn(date, calendar, exceptions);
console.log(`serviços ativos em ${date}: ${[...active].join(", ")}`);
if (active.size === 0) { console.log("nenhum serviço ativo nesta data"); process.exit(0); }

const placeholders = [...active].map(() => "?").join(",");
// Materialized connections table, indexed by (service_id, dep).
// Only a bounded time window is scanned (default 8h); the caller can widen it with PLAN_WINDOW_H.
const windowEnd = departureSec + Number(process.env.PLAN_WINDOW_H ?? 8) * 3600;
const stmt = db.prepare(`
  SELECT trip_id, from_stop, to_stop, dep, arr
  FROM connections
  WHERE service_id IN (${placeholders}) AND dep >= ? AND dep <= ?
  ORDER BY dep`);
console.error(db.prepare(`EXPLAIN QUERY PLAN SELECT trip_id FROM connections WHERE service_id IN (${placeholders}) AND dep >= ? AND dep <= ? ORDER BY dep`).all(...[...active], departureSec, windowEnd).map((r) => r.detail).join(" | "));

function* connections() {
  for (const r of stmt.iterate(...[...active], departureSec, windowEnd)) {
    if (r.arr < r.dep) continue;
    yield { tripId: r.trip_id, fromStop: String(r.from_stop), toStop: String(r.to_stop), dep: r.dep, arr: r.arr };
  }
}

const t0 = Date.now();
const journey = planCsa({ connections: connections(), originStops: [origin], destinationStops: [dest], departureSec, preSorted: true, maxTransfers: 5, transferBufferSec: 120 });
const elapsed = Date.now() - t0;

if (!journey) { console.log("sem conexão possível"); process.exit(0); }
const fmt = (s) => `${String(Math.floor(s / 3600) % 24).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`;
console.log(`chegada ${fmt(journey.arrivalSec)} · ${journey.transfers} transbordo(s) · ${elapsed} ms`);
for (const leg of journey.legs) {
  const info = db.prepare("SELECT r.short_name, r.long_name FROM trips t JOIN routes r ON r.route_id=t.route_id WHERE t.trip_id=?").get(leg.tripId);
  // Independent validation: the leg must appear in the trip's stop sequence in order.
  const seq = db.prepare("SELECT stop_id FROM stop_times WHERE trip_id=? ORDER BY seq").all(leg.tripId).map((r) => r.stop_id);
  const ok = seq.indexOf(leg.fromStop) < seq.indexOf(leg.toStop) && seq.includes(leg.toStop);
  console.log(`- ${info?.short_name ?? "?"} ${info?.long_name ?? ""}: ${leg.fromStop} ${fmt(leg.dep)} → ${leg.toStop} ${fmt(leg.arr)} [válido: ${ok}]`);
  if (!ok) process.exitCode = 1;
}
db.close();
