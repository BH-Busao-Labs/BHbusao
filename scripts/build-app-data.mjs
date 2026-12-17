#!/usr/bin/env node
// Exports compact, app-ready datasets from the full GTFS SQLite database.
// Usage: node --experimental-sqlite scripts/build-app-data.mjs <bhbusao-full.sqlite> <out-dir>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const [dbPath, outDir] = process.argv.slice(2);
if (!dbPath || !outDir) {
  console.error("usage: node --experimental-sqlite scripts/build-app-data.mjs <db.sqlite> <out-dir>");
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });
const db = new DatabaseSync(dbPath);

// 1. Route catalog
const routes = db.prepare(`
  SELECT r.route_id, r.short_name, r.long_name, COUNT(t.trip_id) trips
  FROM routes r LEFT JOIN trips t ON t.route_id = r.route_id
  GROUP BY r.route_id ORDER BY r.short_name`).all();
writeFileSync(join(outDir, "routes.json"), JSON.stringify(routes));

// 2. Stops
const stops = db.prepare("SELECT stop_id, code, name, lat, lon FROM stops ORDER BY name").all();
writeFileSync(join(outDir, "stops.json"), JSON.stringify(stops));

// 3. Reverse index: stop -> routes
const stopRoutes = {};
for (const row of db.prepare(`
  SELECT DISTINCT st.stop_id, t.route_id
  FROM stop_times st JOIN trips t ON t.trip_id = st.trip_id`).all()) {
  (stopRoutes[row.stop_id] ??= []).push(row.route_id);
}
writeFileSync(join(outDir, "stop-routes.json"), JSON.stringify(stopRoutes));

// 4. Per-route detail: directions with representative stops and simplified shape
const tripByRouteDir = db.prepare(`
  SELECT t.trip_id, t.direction, t.shape_id, t.headsign, COUNT(st.stop_id) n
  FROM trips t JOIN stop_times st ON st.trip_id = t.trip_id
  WHERE t.route_id = ? GROUP BY t.direction ORDER BY n DESC`);
const stopsOfTrip = db.prepare("SELECT stop_id, seq, departure FROM stop_times WHERE trip_id = ? ORDER BY seq");
const shapePoints = db.prepare("SELECT lat, lon FROM shapes WHERE shape_id = ? ORDER BY seq");
const timeBounds = db.prepare(`
  SELECT t.direction, MIN(st.departure) first, MAX(st.departure) last
  FROM trips t JOIN stop_times st ON st.trip_id = t.trip_id
  WHERE t.route_id = ? GROUP BY t.direction`);

function simplify(points, maxPoints) {
  if (points.length <= maxPoints) return points;
  const step = Math.ceil(points.length / maxPoints);
  const out = [];
  for (let i = 0; i < points.length; i += step) out.push(points[i]);
  if (out[out.length - 1] !== points[points.length - 1]) out.push(points[points.length - 1]);
  return out;
}

const details = {};
for (const r of routes) {
  const bounds = new Map(timeBounds.all(r.route_id).map((b) => [b.direction, b]));
  const dirs = tripByRouteDir.all(r.route_id).map((t) => {
    const stopsSeq = stopsOfTrip.all(t.trip_id).map((s) => s.stop_id);
    const shape = t.shape_id
      ? simplify(shapePoints.all(t.shape_id).map((p) => [Math.round(p.lat * 1e5) / 1e5, Math.round(p.lon * 1e5) / 1e5]), 300)
      : [];
    const b = bounds.get(t.direction);
    return { direction: t.direction, headsign: t.headsign ?? "", stops: stopsSeq, shape, firstSec: b?.first ?? null, lastSec: b?.last ?? null };
  });
  details[r.route_id] = dirs;
}
writeFileSync(join(outDir, "lines-detail.json"), JSON.stringify(details));

const sz = (f) => (JSON.stringify(f).length / 1e6).toFixed(2) + " MB";
for (const f of [routes, stops, stopRoutes, details]) console.log(sz(f));
db.close();
