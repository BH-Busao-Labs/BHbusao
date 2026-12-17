import { parseCsv, parseGtfsTime } from "./gtfs.js";
import type { GtfsAgency, GtfsRoute, GtfsStop, GtfsTrip, GtfsStopTime } from "./gtfs.js";

export interface GtfsCalendar {
  service_id: string;
  monday: string; tuesday: string; wednesday: string; thursday: string;
  friday: string; saturday: string; sunday: string;
  start_date: string; end_date: string;
}

export interface GtfsCalendarDate {
  service_id: string;
  date: string;
  exception_type: string;
}

export interface GtfsBundle {
  agency: GtfsAgency[];
  routes: GtfsRoute[];
  stops: GtfsStop[];
  trips: GtfsTrip[];
  calendar: GtfsCalendar[];
  calendarDates: GtfsCalendarDate[];
  shapes: Map<string, Array<{ lat: number; lon: number; seq: number }>>;
}

export function parseAgency(text: string): GtfsAgency[] {
  return parseCsv(text).rows.map((r) => ({
    agency_id: r.agency_id ?? "",
    agency_name: r.agency_name ?? "",
    agency_url: r.agency_url,
    agency_timezone: r.agency_timezone ?? "",
  }));
}

export function parseRoutes(text: string): GtfsRoute[] {
  return parseCsv(text).rows.map((r) => ({
    route_id: r.route_id,
    agency_id: r.agency_id,
    route_short_name: r.route_short_name,
    route_long_name: r.route_long_name,
    route_type: r.route_type,
  }));
}

export function parseStops(text: string): GtfsStop[] {
  return parseCsv(text).rows.map((r) => ({
    stop_id: r.stop_id,
    stop_code: r.stop_code,
    stop_name: r.stop_name,
    stop_lat: r.stop_lat,
    stop_lon: r.stop_lon,
  }));
}

export function parseTrips(text: string): GtfsTrip[] {
  return parseCsv(text).rows.map((r) => ({
    trip_id: r.trip_id,
    route_id: r.route_id,
    service_id: r.service_id,
    trip_headsign: r.trip_headsign,
    direction_id: r.direction_id,
    shape_id: r.shape_id,
  }));
}

export function parseCalendar(text: string): GtfsCalendar[] {
  return parseCsv(text).rows.map((r) => ({
    service_id: r.service_id,
    monday: r.monday, tuesday: r.tuesday, wednesday: r.wednesday, thursday: r.thursday,
    friday: r.friday, saturday: r.saturday, sunday: r.sunday,
    start_date: r.start_date, end_date: r.end_date,
  }));
}

export function parseCalendarDates(text: string): GtfsCalendarDate[] {
  return parseCsv(text).rows.map((r) => ({
    service_id: r.service_id,
    date: r.date,
    exception_type: r.exception_type,
  }));
}

export function parseShapeRows(text: string): Map<string, Array<{ lat: number; lon: number; seq: number }>> {
  const out = new Map<string, Array<{ lat: number; lon: number; seq: number }>>();
  for (const r of parseCsv(text).rows) {
    const lat = Number(r.shape_pt_lat), lon = Number(r.shape_pt_lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const seq = Number(r.shape_pt_sequence);
    const list = out.get(r.shape_id) ?? [];
    list.push({ lat, lon, seq });
    out.set(r.shape_id, list);
  }
  for (const [k, v] of out) { v.sort((a, b) => a.seq - b.seq); out.set(k, v); }
  return out;
}

/** Parses one stop_times CSV line (header-aware) into a typed row. */
export function parseStopTimeRow(row: Record<string, string>): GtfsStopTime | null {
  if (!row.trip_id || !row.stop_id) return null;
  return {
    trip_id: row.trip_id,
    stop_id: row.stop_id,
    arrival_time: row.arrival_time ?? "",
    departure_time: row.departure_time ?? "",
    stop_sequence: row.stop_sequence ?? "",
  };
}

export function stopTimeSeconds(st: GtfsStopTime): number | undefined {
  return parseGtfsTime(st.departure_time) ?? parseGtfsTime(st.arrival_time);
}

export interface RouteDayStats {
  routeId: string;
  shortName: string;
  longName: string;
  trips: number;
  directions: number[];
  firstDepartureSec?: number;
  lastDepartureSec?: number;
  stopIds: Set<string>;
}

/**
 * Aggregates trips and stop_times into per-route statistics.
 * `stopTimes` is streamed by the caller (files can exceed 500 MB).
 */
export function buildRouteStats(
  routes: GtfsRoute[],
  trips: GtfsTrip[],
  stopTimes: Iterable<GtfsStopTime>,
): Map<string, RouteDayStats> {
  const tripRoute = new Map<string, string>();
  const stats = new Map<string, RouteDayStats>();
  for (const r of routes) {
    stats.set(r.route_id, {
      routeId: r.route_id,
      shortName: r.route_short_name ?? "",
      longName: r.route_long_name ?? "",
      trips: 0,
      directions: [],
      stopIds: new Set(),
    });
  }
  for (const t of trips) {
    tripRoute.set(t.trip_id, t.route_id);
    const s = stats.get(t.route_id);
    if (!s) continue;
    s.trips++;
    const d = t.direction_id != null ? Number(t.direction_id) : NaN;
    if (Number.isFinite(d) && !s.directions.includes(d)) s.directions.push(d);
  }
  for (const st of stopTimes) {
    const routeId = tripRoute.get(st.trip_id);
    if (!routeId) continue;
    const s = stats.get(routeId);
    if (!s) continue;
    s.stopIds.add(st.stop_id);
    const sec = stopTimeSeconds(st);
    if (sec == null) continue;
    if (s.firstDepartureSec == null || sec < s.firstDepartureSec) s.firstDepartureSec = sec;
    if (s.lastDepartureSec == null || sec > s.lastDepartureSec) s.lastDepartureSec = sec;
  }
  return stats;
}

export interface CoverageReport {
  routesInGtfs: number;
  routesWithTrips: number;
  stopsInGtfs: number;
  trips: number;
  distinctStopsUsed: number;
  bdlinhaEntries: number;
  bdlinhaMatched: number;
  bdlinhaUnmatched: number;
  gtfsUnmatchedByBdlinha: number;
  unmatchedExamples: string[];
}

/** Cross-references the GTFS route short names with the bdlinha conversion table. */
export function coverageReport(
  stats: Map<string, RouteDayStats>,
  bdlinha: Array<{ nl: number; line: string; name: string }>,
): CoverageReport {
  const gtfsShort = new Map<string, string>(); // short name -> route id
  for (const s of stats.values()) {
    if (s.shortName) gtfsShort.set(s.shortName, s.routeId);
  }
  const matched = new Set<string>();
  let bdMatched = 0;
  const unmatchedExamples: string[] = [];
  for (const b of bdlinha) {
    const short = b.line.split("-")[0];
    if (gtfsShort.has(short)) { bdMatched++; matched.add(short); }
    else if (unmatchedExamples.length < 20) unmatchedExamples.push(b.line);
  }
  return {
    routesInGtfs: stats.size,
    routesWithTrips: [...stats.values()].filter((s) => s.trips > 0).length,
    stopsInGtfs: 0,
    trips: [...stats.values()].reduce((a, s) => a + s.trips, 0),
    distinctStopsUsed: 0,
    bdlinhaEntries: bdlinha.length,
    bdlinhaMatched: bdMatched,
    bdlinhaUnmatched: bdlinha.length - bdMatched,
    gtfsUnmatchedByBdlinha: [...gtfsShort.keys()].filter((k) => !matched.has(k)).length,
    unmatchedExamples,
  };
}
