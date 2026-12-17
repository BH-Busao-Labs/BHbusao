#!/usr/bin/env node
// Fast interactive journey planner over the official GTFS SQLite database.
// Time-dependent Dijkstra (single earliest-arrival label per stop) that expands
// only trips departing from reached stops (indexed by from_stop), instead of
// scanning the whole network day. Calendar-aware; validates every leg against
// the trip's real stop sequence.
// Usage: node --experimental-sqlite scripts/plan-fast.mjs <db.sqlite> <YYYYMMDD> <HH:MM> <originStopId> <destStopId>
import { DatabaseSync } from "node:sqlite";
import { activeServicesOn } from "../packages/core/dist/transport/calendar.js";
import { parseCalendar, parseCalendarDates } from "../packages/core/dist/data/gtfsImport.js";

const [dbPath, date, hhmm, origin, dest] = process.argv.slice(2);
if (!dbPath || !date || !hhmm || !origin || !dest) {
  console.error("usage: node --experimental-sqlite scripts/plan-fast.mjs <db.sqlite> <YYYYMMDD> <HH:MM> <originStopId> <destStopId>");
  process.exit(2);
}
const [h, m] = hhmm.split(":").map(Number);
const departureSec = h * 3600 + m * 60;
const MAX_RIDES = Number(process.env.PLAN_MAX_RIDES ?? 4);
const WINDOW_END = departureSec + Number(process.env.PLAN_WINDOW_H ?? 4) * 3600;
const MAX_WAIT = Number(process.env.PLAN_MAX_WAIT_SEC ?? 3600);
const TRANSFER_BUFFER = Number(process.env.PLAN_BUFFER_SEC ?? 120);

const db = new DatabaseSync(dbPath);
const calendar = parseCalendar("service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n" +
  db.prepare("SELECT service_id,mon,tue,wed,thu,fri,sat,sun,start,end FROM calendar").all()
    .map((c) => [c.service_id, c.mon, c.tue, c.wed, c.thu, c.fri, c.sat, c.sun, c.start, c.end].join(",")).join("\n"));
const exceptions = parseCalendarDates("service_id,date,exception_type\n" +
  db.prepare("SELECT service_id,date,exception FROM calendar_dates").all()
    .map((e) => [e.service_id, e.date, e.exception].join(",")).join("\n"));

const active = [...activeServicesOn(date, calendar, exceptions)];
if (active.length === 0) { console.log("nenhum serviço ativo nesta data"); process.exit(0); }
const ph = active.map(() => "?").join(",");

const stopCoord = new Map(db.prepare("SELECT stop_id, lat, lon FROM stops").all().map((r) => [r.stop_id, { lat: r.lat, lon: r.lon }]));
const destCoord = stopCoord.get(dest);
const VMAX = 15; // m/s: admissible upper bound for bus speed
function haversine(a, b) {
  const R = 6371000, toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
function heuristic(stop) {
  const c = stopCoord.get(stop);
  if (!c || !destCoord) return 0;
  return haversine(c, destCoord) / VMAX;
}
const connFrom = db.prepare(`
  SELECT trip_id, to_stop, dep, arr FROM connections
  WHERE from_stop = ? AND service_id IN (${ph}) AND dep >= ? AND dep <= ?
  ORDER BY dep`);
const tripAfter = db.prepare(`
  SELECT from_stop, to_stop, dep, arr FROM connections
  WHERE trip_id = ? AND dep >= ? ORDER BY dep`);

class Heap {
  constructor() { this.a = []; }
  push(x) { const a = this.a; a.push(x); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= x.f) break; a[i] = a[p]; i = p; } a[i] = x; }
  pop() { const a = this.a; const top = a[0]; const last = a.pop(); if (a.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= a.length) break; if (c + 1 < a.length && a[c + 1].f < a[c].f) c++; if (a[c].f >= last.f) break; a[i] = a[c]; i = c; } a[i] = last; } return top; }
  get size() { return this.a.length; }
}

const t0 = performance.now();
const best = new Map(); // stop -> { t, rides }
const parent = new Map(); // stop -> leg info
const expanded = new Set();
const heap = new Heap();
best.set(origin, { t: departureSec, rides: 0 });
heap.push({ stop: origin, t: departureSec, rides: 0, f: departureSec + heuristic(origin) });

let found = null;
while (heap.size) {
  const st = heap.pop();
  const b = best.get(st.stop);
  if (!b || b.t !== st.t) continue;
  if (st.t > WINDOW_END) break;
  if (st.stop === dest) { found = { arr: st.t, rides: st.rides, stop: st.stop }; break; }
  if (st.rides >= MAX_RIDES) continue;

  const firstBoard = st.rides === 0 && st.t === departureSec;
  const boardAfter = firstBoard ? st.t : st.t + TRANSFER_BUFFER;
  for (const c of connFrom.all(st.stop, ...active, boardAfter, Math.min(WINDOW_END, st.t + MAX_WAIT))) {
    const expKey = c.trip_id;
    if (expanded.has(expKey)) continue;
    expanded.add(expKey);
    for (const leg of tripAfter.all(c.trip_id, c.dep)) {
      if (leg.arr > WINDOW_END) break;
      const nrides = st.rides + 1;
      const cur = best.get(leg.to_stop);
      if (cur === undefined || leg.arr < cur.t) {
        best.set(leg.to_stop, { t: leg.arr, rides: nrides });
        parent.set(leg.to_stop, { from: st.stop, tripId: c.trip_id, dep: c.dep, arr: leg.arr, toStop: leg.to_stop });
        heap.push({ stop: leg.to_stop, t: leg.arr, rides: nrides, f: leg.arr + heuristic(leg.to_stop) });
      }
    }
  }
}
const elapsed = performance.now() - t0;
const fmt = (s) => `${String(Math.floor(s / 3600) % 24).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`;
if (!found) { console.log(`sem conexão possível (${elapsed.toFixed(0)} ms)`); db.close(); process.exit(0); }
const legs = [];
let cur = found.stop;
const seen = new Set();
while (cur !== origin && parent.has(cur) && !seen.has(cur)) {
  seen.add(cur);
  const p = parent.get(cur);
  legs.unshift({ tripId: p.tripId, boardStop: p.from, dep: p.dep, arr: p.arr, toStop: p.toStop });
  cur = p.from;
}
const merged = [];
for (const l of legs) {
  const last = merged[merged.length - 1];
  if (last && last.tripId === l.tripId) { last.arr = l.arr; last.toStop = l.toStop; }
  else merged.push({ ...l });
}
console.log(`chegada ${fmt(found.arr)} · ${Math.max(0, merged.length - 1)} transbordo(s) · ${elapsed.toFixed(1)} ms`);
const routeStmt = db.prepare("SELECT r.short_name, r.long_name FROM trips t JOIN routes r ON r.route_id=t.route_id WHERE t.trip_id=?");
const seqStmt = db.prepare("SELECT stop_id FROM stop_times WHERE trip_id=? ORDER BY seq");
for (const leg of merged) {
  const info = routeStmt.get(leg.tripId);
  const seq = seqStmt.all(leg.tripId).map((r) => r.stop_id);
  const ok = seq.indexOf(leg.boardStop) >= 0 && seq.indexOf(leg.boardStop) < seq.indexOf(leg.toStop);
  console.log(`- ${info?.short_name ?? "?"} ${info?.long_name ?? ""}: ${leg.boardStop} ${fmt(leg.dep)} → ${leg.toStop} ${fmt(leg.arr)} [válido: ${ok}]`);
  if (!ok) process.exitCode = 1;
}
db.close();
