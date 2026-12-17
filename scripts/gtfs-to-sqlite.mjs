#!/usr/bin/env node
// Builds a queryable SQLite database from an official GTFS directory.
// Usage: node --experimental-sqlite scripts/gtfs-to-sqlite.mjs <gtfs-dir> <out.sqlite>
// Node >= 22.5 required (node:sqlite). Streams stop_times.txt (can exceed 500 MB).
import { DatabaseSync } from "node:sqlite";
import { closeSync, openSync, readFileSync, readSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parseCsv, parseGtfsTime } from "../packages/core/dist/data/gtfs.js";

const [gtfsDir, outPath] = process.argv.slice(2);
if (!gtfsDir || !outPath) {
  console.error("usage: node --experimental-sqlite scripts/gtfs-to-sqlite.mjs <gtfs-dir> <out.sqlite>");
  process.exit(2);
}
if (existsSync(outPath)) rmSync(outPath);

const db = new DatabaseSync(outPath);
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE TABLE agency (agency_id TEXT PRIMARY KEY, name TEXT, url TEXT, timezone TEXT);
CREATE TABLE routes (route_id TEXT PRIMARY KEY, short_name TEXT, long_name TEXT, route_type TEXT);
CREATE TABLE stops (stop_id TEXT PRIMARY KEY, code TEXT, name TEXT, lat REAL, lon REAL);
CREATE TABLE trips (trip_id TEXT PRIMARY KEY, route_id TEXT, service_id TEXT, headsign TEXT, direction INTEGER, shape_id TEXT);
CREATE TABLE stop_times (trip_id TEXT, stop_id TEXT, seq INTEGER, arrival INTEGER, departure INTEGER);
CREATE TABLE shapes (shape_id TEXT, seq INTEGER, lat REAL, lon REAL);
CREATE TABLE calendar (service_id TEXT PRIMARY KEY, mon INT, tue INT, wed INT, thu INT, fri INT, sat INT, sun INT, start TEXT, end TEXT);
CREATE TABLE calendar_dates (service_id TEXT, date TEXT, exception INT);
`);

function eachRow(file, cb) {
  const fd = openSync(join(gtfsDir, file), "r");
  const buf = Buffer.allocUnsafe(1 << 20);
  let rest = "", headers = null;
  try {
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      const chunk = rest + buf.toString("utf8", 0, n);
      const lines = chunk.split("\n");
      rest = lines.pop() ?? "";
      for (const line0 of lines) {
        const line = line0.endsWith("\r") ? line0.slice(0, -1) : line0;
        if (headers === null) { headers = line.split(","); continue; }
        if (!line) continue;
        const vals = line.split(",");
        const row = {};
        headers.forEach((h, i) => { row[h.trim()] = vals[i]; });
        cb(row);
      }
    }
  } finally { closeSync(fd); }
}

const readCsv = (f) => parseCsv(readFileSync(join(gtfsDir, f), "utf8")).rows;

db.exec("BEGIN");
{
  const ins = db.prepare("INSERT OR REPLACE INTO agency VALUES (?,?,?,?)");
  for (const r of readCsv("agency.txt")) ins.run(r.agency_id, r.agency_name, r.agency_url, r.agency_timezone);
}
{
  const ins = db.prepare("INSERT OR REPLACE INTO routes VALUES (?,?,?,?)");
  for (const r of readCsv("routes.txt")) ins.run(r.route_id, r.route_short_name, r.route_long_name, r.route_type);
}
{
  const ins = db.prepare("INSERT OR REPLACE INTO stops VALUES (?,?,?,?,?)");
  for (const r of readCsv("stops.txt")) ins.run(r.stop_id, r.stop_code, r.stop_name, Number(r.stop_lat), Number(r.stop_lon));
}
{
  const ins = db.prepare("INSERT OR REPLACE INTO trips VALUES (?,?,?,?,?,?)");
  for (const r of readCsv("trips.txt")) ins.run(r.trip_id, r.route_id, r.service_id, r.trip_headsign, Number(r.direction_id ?? 0), r.shape_id);
}
{
  const ins = db.prepare("INSERT INTO shapes VALUES (?,?,?,?)");
  for (const r of readCsv("shapes.txt")) ins.run(r.shape_id, Number(r.shape_pt_sequence), Number(r.shape_pt_lat), Number(r.shape_pt_lon));
}
{
  const ins = db.prepare("INSERT OR REPLACE INTO calendar VALUES (?,?,?,?,?,?,?,?,?,?)");
  for (const r of readCsv("calendar.txt")) ins.run(r.service_id, +r.monday, +r.tuesday, +r.wednesday, +r.thursday, +r.friday, +r.saturday, +r.sunday, r.start_date, r.end_date);
}
{
  const ins = db.prepare("INSERT INTO calendar_dates VALUES (?,?,?)");
  for (const r of readCsv("calendar_dates.txt")) ins.run(r.service_id, r.date, Number(r.exception_type));
}
db.exec("COMMIT");

db.exec("BEGIN");
let stops = 0;
{
  const ins = db.prepare("INSERT INTO stop_times VALUES (?,?,?,?,?)");
  eachRow("stop_times.txt", (r) => {
    ins.run(r.trip_id, r.stop_id, Number(r.stop_sequence), parseGtfsTime(r.arrival_time) ?? null, parseGtfsTime(r.departure_time) ?? null);
    if (++stops % 1_000_000 === 0) { db.exec("COMMIT; BEGIN"); console.error(`stop_times: ${stops}`); }
  });
}
db.exec("COMMIT");

db.exec(`
CREATE INDEX idx_trips_route ON trips(route_id);
CREATE INDEX idx_trips_service ON trips(service_id);
CREATE INDEX idx_st_on_trip ON stop_times(trip_id, seq);
CREATE INDEX idx_st_on_stop ON stop_times(stop_id);
CREATE INDEX idx_shapes ON shapes(shape_id, seq);
ANALYZE;
`);

for (const t of ["agency", "routes", "stops", "trips", "stop_times", "shapes", "calendar", "calendar_dates"]) {
  const { n } = db.prepare(`SELECT COUNT(*) n FROM ${t}`).get();
  console.log(`${t}: ${n}`);
}
const q = db.prepare("SELECT COUNT(*) n FROM trips t JOIN stop_times st ON st.trip_id = t.trip_id WHERE t.route_id = ?");
console.log("sample route 561787 stop_times:", q.get("561787").n);
db.close();
