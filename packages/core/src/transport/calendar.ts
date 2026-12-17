import type { GtfsCalendar, GtfsCalendarDate } from "../data/gtfsImport.js";
import type { Connection } from "./csa.js";
import { parseGtfsTime } from "../data/gtfs.js";

const WEEKDAY_KEYS: Array<keyof GtfsCalendar> = [
  "sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday",
];

/** Days a service runs on a date (YYYYMMDD), honoring calendar + exceptions. */
export function activeServicesOn(
  date: string,
  calendar: GtfsCalendar[],
  exceptions: GtfsCalendarDate[],
): Set<string> {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(4, 6));
  const d = Number(date.slice(6, 8));
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const active = new Set<string>();
  for (const c of calendar) {
    if (date < c.start_date || date > c.end_date) continue;
    const key = WEEKDAY_KEYS[weekday];
    if (String(c[key]) === "1") active.add(c.service_id);
  }
  for (const e of exceptions) {
    if (e.date !== date) continue;
    if (e.exception_type === "1") active.add(e.service_id);
    else if (e.exception_type === "2") active.delete(e.service_id);
  }
  return active;
}

export interface StopTimeRow {
  trip_id: string;
  stop_id: string;
  stop_sequence: number;
  arrival_time: string;
  departure_time: string;
}

export interface TripRow {
  trip_id: string;
  service_id: string;
}

/**
 * Builds CSA connections for the trips active on a date.
 * Consecutive stop_times of the same trip become ride connections.
 */
export function buildConnections(
  trips: TripRow[],
  stopTimes: StopTimeRow[],
  activeServiceIds: Set<string>,
): Connection[] {
  const activeTrips = new Set(
    trips.filter((t) => activeServiceIds.has(t.service_id)).map((t) => t.trip_id),
  );
  const byTrip = new Map<string, StopTimeRow[]>();
  for (const st of stopTimes) {
    if (!activeTrips.has(st.trip_id)) continue;
    const list = byTrip.get(st.trip_id) ?? [];
    list.push(st);
    byTrip.set(st.trip_id, list);
  }
  const out: Connection[] = [];
  for (const [tripId, list] of byTrip) {
    list.sort((a, b) => a.stop_sequence - b.stop_sequence);
    for (let i = 0; i < list.length - 1; i++) {
      const dep = parseGtfsTime(list[i].departure_time);
      const arr = parseGtfsTime(list[i + 1].arrival_time);
      if (dep == null || arr == null || arr < dep) continue; // never invent times
      out.push({ tripId, fromStop: list[i].stop_id, toStop: list[i + 1].stop_id, dep, arr });
    }
  }
  return out.sort((a, b) => a.dep - b.dep || a.arr - b.arr);
}
