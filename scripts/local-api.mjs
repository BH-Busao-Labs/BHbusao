#!/usr/bin/env node
// Local operational API for BH Busão (desktop/Android-style local service).
// - Binds exclusively to 127.0.0.1.
// - Bearer token auth, generated per process (or BHBUSAO_TOKEN for tests).
// - Serves the static Web build (injecting the token into the in-memory HTML
//   only, never into URLs or persistent storage) and typed JSON endpoints.
// Usage: node --experimental-sqlite scripts/local-api.mjs <db.sqlite> [port] [web-dist-dir]
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { activeServicesOn } from "../packages/core/dist/transport/calendar.js";
import { parseJsonFeed, parseCsvFeed } from "../packages/core/dist/data/pbh.js";
import { planJourney } from "../packages/core/dist/transport/astar.js";
import { parseCalendar, parseCalendarDates } from "../packages/core/dist/data/gtfsImport.js";

const [dbPath, portArg, webDirArg] = process.argv.slice(2);
if (!dbPath) {
  console.error("usage: node --experimental-sqlite scripts/local-api.mjs <db.sqlite> [port] [web-dist-dir]");
  process.exit(2);
}
const PORT = Number(portArg ?? 8787);
const WEB_DIR = webDirArg ?? join(import.meta.dirname, "..", "apps", "web", "dist");
const TOKEN = process.env.BHBUSAO_TOKEN ?? randomBytes(32).toString("base64url");
const db = new DatabaseSync(dbPath);

const calendar = parseCalendar("service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n" +
  db.prepare("SELECT service_id,mon,tue,wed,thu,fri,sat,sun,start,end FROM calendar").all()
    .map((c) => [c.service_id, c.mon, c.tue, c.wed, c.thu, c.fri, c.sat, c.sun, c.start, c.end].join(",")).join("\n"));
const exceptions = parseCalendarDates("service_id,date,exception_type\n" +
  db.prepare("SELECT service_id,date,exception FROM calendar_dates").all()
    .map((e) => [e.service_id, e.date, e.exception].join(",")).join("\n"));

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'",
  });
  res.end(data);
}

function parseDateTime(date, time) {
  if (!/^\d{8}$/.test(date ?? "") || !/^\d{2}:\d{2}$/.test(time ?? "")) return null;
  const [h, m] = time.split(":").map(Number);
  if (h > 23 || m > 59) return null;
  return { date, sec: h * 3600 + m * 60 };
}

function activeFor(date) {
  return [...activeServicesOn(date, calendar, exceptions)];
}

function plan({ origin, dest, date, time, maxRides }) {
  const dt = parseDateTime(date, time);
  if (!dt) return { error: "invalid_datetime" };
  const active = activeFor(date);
  if (active.length === 0) return { error: "no_service" };
  const ph = active.map(() => "?").join(",");
  const connFrom = db.prepare(`SELECT trip_id, to_stop, dep, arr FROM connections WHERE from_stop = ? AND service_id IN (${ph}) AND dep >= ? AND dep <= ? ORDER BY dep`);
  const tripAfter = db.prepare("SELECT from_stop, to_stop, dep, arr FROM connections WHERE trip_id = ? AND dep >= ? ORDER BY dep");
  const coords = new Map(db.prepare("SELECT stop_id, lat, lon FROM stops").all().map((r) => [r.stop_id, { lat: r.lat, lon: r.lon }]));
  const provider = {
    stopCoords: () => coords,
    connectionsFrom: (stop, after, max) => connFrom.all(stop, ...active, after, max)
      .map((r) => ({ tripId: r.trip_id, fromStop: stop, toStop: r.to_stop, dep: r.dep, arr: r.arr })),
    tripConnections: (tripId, minDep) => tripAfter.all(tripId, minDep)
      .map((r) => ({ tripId, fromStop: r.from_stop, toStop: r.to_stop, dep: r.dep, arr: r.arr })),
  };
  const t0 = performance.now();
  const journey = planJourney(provider, {
    origin, destination: dest, departureSec: dt.sec,
    maxRides: Math.min(Math.max(Number(maxRides ?? 4), 1), 6),
  });
  const elapsedMs = Math.round(performance.now() - t0);
  if (!journey) return { journey: null, elapsedMs, services: active };
  const routeStmt = db.prepare("SELECT r.route_id, r.short_name, r.long_name, t.direction FROM trips t JOIN routes r ON r.route_id = t.route_id WHERE t.trip_id = ?");
  const stopStmt = db.prepare("SELECT stop_id, name FROM stops WHERE stop_id = ?");
  const legs = journey.legs.map((l) => ({
    ...l,
    route: routeStmt.get(l.tripId) ?? null,
    boardStopName: stopStmt.get(l.boardStop)?.name ?? null,
    alightStopName: stopStmt.get(l.alightStop)?.name ?? null,
  }));
  return { journey: { ...journey, legs }, elapsedMs, services: active };
}

function departures(stopId, date, time, limit) {
  const dt = parseDateTime(date, time);
  if (!dt) return { error: "invalid_datetime" };
  const active = activeFor(date);
  if (active.length === 0) return { error: "no_service" };
  const ph = active.map(() => "?").join(",");
  const rows = db.prepare(`
    SELECT d.dep, d.trip_id, d.direction, d.headsign, r.route_id, r.short_name, r.long_name
    FROM departures d JOIN routes r ON r.route_id = d.route_id
    WHERE d.stop_id = ? AND d.service_id IN (${ph}) AND d.dep >= ?
    ORDER BY d.dep LIMIT ?`).all(stopId, ...active, dt.sec, Math.min(Math.max(limit, 1), 100));
  return { rows, services: active };
}

let bdCache = null;
function bdlinha() {
  if (bdCache) return bdCache;
  try { bdCache = JSON.parse(readFileSync(join(WEB_DIR, "data", "bdlinha.json"), "utf8")); } catch { bdCache = {}; }
  return bdCache;
}

let snapCache = null; // { fetchedAt, feed, vehicles }
let inflight = null;
const SNAP_FILE = `${dbPath}.vehicles.json`;
function loadSnap() {
  if (snapCache) return snapCache;
  try { snapCache = JSON.parse(readFileSync(SNAP_FILE, "utf8")); } catch { snapCache = null; }
  return snapCache;
}
function saveSnap(snap) {
  snapCache = snap;
  try { writeFileSync(SNAP_FILE, JSON.stringify(snap)); } catch {}
}
async function fetchVehiclesOnce() {
  const now = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const r = await fetch("https://temporeal.pbh.gov.br/?param=D", { signal: controller.signal, headers: { "User-Agent": "BHBusao/0.1 (+https://github.com/BH-Busao-Labs/BHbusao)", Accept: "*/*" } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const parsed = parseJsonFeed(await r.text(), now);
    if (parsed.length === 0) throw new Error("feed vazio ou desatualizado");
    const bd = bdlinha();
    const vehicles = parsed.map((p) => {
      const conv = bd[p.lineCodeRaw] ?? null;
      const age = now - p.reportedAt;
      return {
        id: p.sourceVehicleId, lineCode: p.lineCodeRaw || null, line: conv ? conv.line : null, lineName: conv ? conv.name : null,
        lat: p.lat, lon: p.lon, bearing: p.bearing ?? null, speedKmh: p.speedMps != null ? Math.round(p.speedMps * 36) / 10 : null,
        reportedAt: p.reportedAt, ageMs: age,
        freshness: age <= 120000 ? "current" : age <= 300000 ? "delayed" : "stale", source: "pbh-sumob",
      };
    });
    return { fetchedAt: now, feed: "pbh-json", vehicles };
  } finally { clearTimeout(timer); }
}
async function vehicles(res) {
  const now = Date.now();
  const last = snapCache ?? loadSnap();
  const fresh = last && now - last.fetchedAt < 20000;
  if (!fresh) {
    if (!inflight) {
      inflight = fetchVehiclesOnce()
        .then((snap) => { saveSnap(snap); return snap; })
        .catch((e) => ({ error: String(e?.message ?? e) }))
        .finally(() => { inflight = null; });
    }
    const result = await inflight;
    if (!result.error) {
      return json(res, 200, { source: "pbh-sumob", fetchedAt: result.fetchedAt, feed: result.feed, available: true, stale: false, error: null, count: result.vehicles.length, vehicles: result.vehicles });
    }
    if (last) {
      const ageMs = now - last.fetchedAt;
      return json(res, 200, { source: "pbh-sumob", fetchedAt: last.fetchedAt, feed: last.feed, available: false, stale: true, ageMs, error: result.error, count: last.vehicles.length,
        vehicles: last.vehicles.map((v) => ({ ...v, ageMs: now - v.reportedAt, freshness: "stale" })) });
    }
    return json(res, 503, { error: "source_unavailable", detail: result.error, available: false });
  }
  return json(res, 200, { source: "pbh-sumob", fetchedAt: last.fetchedAt, feed: last.feed, available: true, stale: false, error: null, count: last.vehicles.length, vehicles: last.vehicles });
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  if (url.hostname !== "127.0.0.1") return json(res, 403, { error: "invalid_host" });
  const host = req.headers.host;
  if (host !== `127.0.0.1:${PORT}`) return json(res, 403, { error: "invalid_host" });
  const origin = req.headers.origin;
  if (origin && origin !== `http://127.0.0.1:${PORT}`) return json(res, 403, { error: "invalid_origin" });

  if (url.pathname === "/api/health") return json(res, 200, { status: "ok" });

  if (url.pathname.startsWith("/api/")) {
    const auth = req.headers.authorization ?? "";
    if (auth !== `Bearer ${TOKEN}`) return json(res, 401, { error: "unauthorized" });
    if (req.method !== "GET") return json(res, 405, { error: "method_not_allowed" });

    if (url.pathname === "/api/v1/status") {
      const counts = {};
      for (const t of ["routes", "stops", "trips", "stop_times", "connections"]) counts[t] = db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
      return json(res, 200, { version: "1", source: "pbh-gtfs", dataVersion: "2026-12-17", counts });
    }
    if (url.pathname === "/api/v1/lines") {
      const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      const rows = q
        ? db.prepare("SELECT route_id, short_name, long_name FROM routes WHERE lower(short_name) LIKE ? OR lower(long_name) LIKE ? ORDER BY short_name LIMIT 100").all(`%${q}%`, `%${q}%`)
        : db.prepare("SELECT route_id, short_name, long_name FROM routes ORDER BY short_name LIMIT 100").all();
      return json(res, 200, { rows });
    }
    if (url.pathname === "/api/v1/stops") {
      const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      const rows = q
        ? db.prepare("SELECT stop_id, code, name, lat, lon FROM stops WHERE lower(name) LIKE ? ORDER BY name LIMIT 100").all(`%${q}%`)
        : db.prepare("SELECT stop_id, code, name, lat, lon FROM stops ORDER BY name LIMIT 100").all();
      return json(res, 200, { rows });
    }
    const depMatch = url.pathname.match(/^\/api\/v1\/stops\/([^/]+)\/departures$/);
    if (depMatch) {
      const r = departures(depMatch[1], url.searchParams.get("date"), url.searchParams.get("time"), Number(url.searchParams.get("limit") ?? 12));
      return json(res, r.error ? 400 : 200, r);
    }
    if (url.pathname === "/api/v1/vehicles") {
      return vehicles(res).catch((e) => json(res, 503, { error: "source_unavailable", detail: String(e?.message ?? e) }));
    }
    if (url.pathname === "/api/v1/plan") {
      const origin = url.searchParams.get("origin") ?? "";
      const dest = url.searchParams.get("dest") ?? "";
      if (!origin || !dest) return json(res, 400, { error: "missing_origin_or_dest" });
      const r = plan({ origin, dest, date: url.searchParams.get("date"), time: url.searchParams.get("time"), maxRides: url.searchParams.get("maxRides") });
      return json(res, r.error ? 400 : 200, r);
    }
    return json(res, 404, { error: "not_found" });
  }

  // Static Web app (public assets). Path traversal is rejected.
  if (req.method !== "GET") return json(res, 405, { error: "method_not_allowed" });
  let rel = url.pathname === "/" ? "/index.html" : url.pathname;
  if (rel.includes("..")) return json(res, 404, { error: "not_found" });
  let file = normalize(join(WEB_DIR, rel));
  if (!file.startsWith(normalize(WEB_DIR))) return json(res, 404, { error: "not_found" });
  if (!existsSync(file) || statSync(file).isDirectory()) {
    const asDir = join(file, "index.html");
    if (existsSync(asDir)) file = asDir; else return json(res, 404, { error: "not_found" });
  }
  const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".map": "application/json" }[extname(file)] ?? "application/octet-stream";
  if (file.endsWith("index.html")) {
    const html = readFileSync(file, "utf8").replace("</head>", `<script>window.BHBUSAO_TOKEN=${JSON.stringify(TOKEN)};</script></head>`);
    res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    return res.end(html);
  }
  res.writeHead(200, { "Content-Type": mime, "X-Content-Type-Options": "nosniff" });
  res.end(readFileSync(file));
});

server.listen(PORT, "127.0.0.1", () => {
  console.error(`BH Busão local API em http://127.0.0.1:${PORT} (web: ${WEB_DIR})`);
  if (process.env.BHBUSAO_PRINT_TOKEN === "1") console.log(TOKEN);
});
