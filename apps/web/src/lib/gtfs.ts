// Local GTFS base access (generated from official PBH open data, CC-BY).
export interface RouteVM { route_id: string; short_name: string; long_name: string; trips: number; }
export interface StopVM { stop_id: string; code: string; name: string; lat: number; lon: number; }
export interface DirectionDetail {
  direction: number; headsign: string; stops: string[]; shape: [number, number][];
  firstSec: number | null; lastSec: number | null;
}

const cache = new Map<string, unknown>();

async function loadJson<T>(name: string): Promise<T> {
  if (cache.has(name)) return cache.get(name) as T;
  const r = await fetch(`${import.meta.env.BASE_URL}data/${name}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d = (await r.json()) as T;
  cache.set(name, d);
  return d;
}

export const loadRoutes = () => loadJson<RouteVM[]>("routes.json");
export const loadStops = () => loadJson<StopVM[]>("stops.json");
export const loadStopRoutes = () => loadJson<Record<string, string[]>>("stop-routes.json");
export const loadLineDetails = () => loadJson<Record<string, DirectionDetail[]>>("lines-detail.json");

export function fmtSec(sec: number | null): string {
  if (sec == null) return "—";
  const h = Math.floor(sec / 3600) % 24;
  const m = Math.floor((sec % 3600) / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
