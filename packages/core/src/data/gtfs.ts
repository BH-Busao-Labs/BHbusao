export interface GtfsTable { headers: string[]; rows: Record<string, string>[]; }

export function parseCsv(text: string): GtfsTable {
  const lines = text.split(/\r?\n/);
  if (lines.length === 0) return { headers: [], rows: [] };
  const headers = splitCsvLine(lines[0]);
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === "") continue;
    const vals = splitCsvLine(lines[i]);
    const row: Record<string, string> = {};
    headers.forEach((h, j) => { row[h] = vals[j] ?? ""; });
    rows.push(row);
  }
  return { headers, rows };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = false;
      } else cur += c;
    } else {
      if (c === '"') inQ = true;
      else if (c === ",") { out.push(cur); cur = ""; }
      else cur += c;
    }
  }
  out.push(cur);
  return out;
}

export function parseGtfsTime(s: string): number | undefined {
  // seconds since midnight, supports >24:00
  const m = s.trim().match(/^(\d{1,3}):(\d{2}):(\d{2})$/);
  if (!m) return undefined;
  const h = Number(m[1]), mi = Number(m[2]), se = Number(m[3]);
  if (!Number.isFinite(h) || !Number.isFinite(mi) || !Number.isFinite(se)) return undefined;
  return h * 3600 + mi * 60 + se;
}

export interface GtfsAgency { agency_id: string; agency_name: string; agency_url?: string; agency_timezone: string; }
export interface GtfsRoute { route_id: string; agency_id?: string; route_short_name?: string; route_long_name?: string; route_type?: string; }
export interface GtfsStop { stop_id: string; stop_code?: string; stop_name: string; stop_lat: string; stop_lon: string; }
export interface GtfsTrip { trip_id: string; route_id: string; service_id: string; trip_headsign?: string; direction_id?: string; shape_id?: string; }
export interface GtfsStopTime { trip_id: string; stop_id: string; arrival_time: string; departure_time: string; stop_sequence: string; }

export function mapTable<T>(t: GtfsTable, fn: (r: Record<string, string>) => T): T[] {
  return t.rows.map(fn);
}
