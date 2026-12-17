#!/usr/bin/env node
// Offline GTFS processing for BH Busão.
// Usage: node scripts/gtfs-process.mjs <gtfs-dir> <bdlinha-json> <out-dir>
// Streams stop_times.txt (can exceed 500 MB) and writes a compact route index + coverage report.
import { closeSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseCsv } from "../packages/core/dist/data/gtfs.js";
import {
  parseRoutes, parseStops, parseTrips, parseStopTimeRow,
  buildRouteStats, coverageReport,
} from "../packages/core/dist/data/gtfsImport.js";

const [gtfsDir, bdlinhaPath, outDir] = process.argv.slice(2);
if (!gtfsDir || !bdlinhaPath || !outDir) {
  console.error("usage: node scripts/gtfs-process.mjs <gtfs-dir> <bdlinha-json> <out-dir>");
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });

const read = (f) => readFileSync(join(gtfsDir, f), "utf8");

const routes = parseRoutes(read("routes.txt"));
const stops = parseStops(read("stops.txt"));
const trips = parseTrips(read("trips.txt"));

function* streamStopTimes() {
  const fd = openSync(join(gtfsDir, "stop_times.txt"), "r");
  const buf = Buffer.allocUnsafe(1 << 20);
  let rest = "";
  let headers = null;
  try {
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      const chunk = rest + buf.toString("utf8", 0, n);
      const lines = chunk.split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        const clean = line.endsWith("\r") ? line.slice(0, -1) : line;
        if (headers === null) { headers = clean.split(","); continue; }
        if (!clean) continue;
        const vals = clean.split(",");
        const row = {};
        headers.forEach((h, i) => { row[h.trim()] = vals[i]; });
        const st = parseStopTimeRow(row);
        if (st) yield st;
      }
    }
  } finally {
    closeSync(fd);
  }
}

const stats = buildRouteStats(routes, trips, streamStopTimes());

const bd = JSON.parse(readFileSync(bdlinhaPath, "utf8"));
const bdlinha = bd.result.records.map((r) => ({ nl: Number(r.NumeroLinha), line: r.Linha, name: r.Nome }));

const report = coverageReport(stats, bdlinha);
report.stopsInGtfs = stops.length;
const distinctStopsUsed = new Set();
for (const s of stats.values()) for (const id of s.stopIds) distinctStopsUsed.add(id);
report.distinctStopsUsed = distinctStopsUsed.size;

const routesOut = [...stats.values()].map((s) => ({
  routeId: s.routeId,
  shortName: s.shortName,
  longName: s.longName,
  trips: s.trips,
  directions: s.directions,
  firstDepartureSec: s.firstDepartureSec ?? null,
  lastDepartureSec: s.lastDepartureSec ?? null,
  stops: [...s.stopIds],
}));

writeFileSync(join(outDir, "routes-index.json"), JSON.stringify(routesOut));
writeFileSync(join(outDir, "coverage-report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
