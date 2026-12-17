#!/usr/bin/env node
// Lists the next scheduled departures from a stop for a date/time using the active services.
// Usage: node --experimental-sqlite scripts/next-departures.mjs <db.sqlite> <YYYYMMDD> <HH:MM> <stopId> [limit]
import { DatabaseSync } from "node:sqlite";
import { activeServicesOn } from "../packages/core/dist/transport/calendar.js";
import { parseCalendar, parseCalendarDates } from "../packages/core/dist/data/gtfsImport.js";

const [dbPath, date, hhmm, stopId, limitArg] = process.argv.slice(2);
if (!dbPath || !date || !hhmm || !stopId) {
  console.error("usage: node --experimental-sqlite scripts/next-departures.mjs <db.sqlite> <YYYYMMDD> <HH:MM> <stopId> [limit]");
  process.exit(2);
}
const [h, m] = hhmm.split(":").map(Number);
const fromSec = h * 3600 + m * 60;
const limit = Number(limitArg ?? 20);
const db = new DatabaseSync(dbPath);
const calendar = parseCalendar("service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n" +
  db.prepare("SELECT service_id,mon,tue,wed,thu,fri,sat,sun,start,end FROM calendar").all()
    .map((c) => [c.service_id, c.mon, c.tue, c.wed, c.thu, c.fri, c.sat, c.sun, c.start, c.end].join(",")).join("\n"));
const exceptions = parseCalendarDates("service_id,date,exception_type\n" +
  db.prepare("SELECT service_id,date,exception FROM calendar_dates").all()
    .map((e) => [e.service_id, e.date, e.exception].join(",")).join("\n"));
const active = [...activeServicesOn(date, calendar, exceptions)];
const fmt = (s) => `${String(Math.floor(s / 3600) % 24).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(1, "0").padStart(2, "0")}`;
if (active.length === 0) { console.log("nenhum serviço ativo nesta data"); process.exit(0); }
const ph = active.map(() => "?").join(",");
const t0 = performance.now();
const rows = db.prepare(`
  SELECT d.dep, d.trip_id, d.direction, d.headsign, r.short_name, r.long_name
  FROM departures d JOIN routes r ON r.route_id = d.route_id
  WHERE d.stop_id = ? AND d.service_id IN (${ph}) AND d.dep >= ?
  ORDER BY d.dep LIMIT ?`).all(stopId, ...active, fromSec, limit);
console.log(`próximas partidas programadas em ${date} ${hhmm} (${(performance.now() - t0).toFixed(1)} ms)`);
for (const r of rows) {
  console.log(`${fmt(r.dep)} · ${r.short_name} ${r.long_name} · ${r.direction === 0 ? "ida" : "volta"} · ${r.headsign ?? ""} · viagem ${r.trip_id}`);
}
if (rows.length === 0) console.log("nenhuma partida programada encontrada");
db.close();
