export interface LatLng { lat: number; lon: number; }

export function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function bearingDeg(a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const y = Math.sin(toRad(b.lon - a.lon)) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lon - a.lon));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

// Belo Horizonte bounding box
export const BH_BOUNDS = { minLat: -20.05, maxLat: -19.78, minLon: -44.10, maxLon: -43.85 };

export function withinBH(p: LatLng): boolean {
  return p.lat >= BH_BOUNDS.minLat && p.lat <= BH_BOUNDS.maxLat && p.lon >= BH_BOUNDS.minLon && p.lon <= BH_BOUNDS.maxLon;
}

export function normalizeText(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

export function dataFreshness(reportedAt: number, now: number, currentMs: number, delayedMs: number, staleMs: number): import("../domain/models").DataFreshness {
  const age = now - reportedAt;
  if (age < 0) return "invalid";
  if (age <= currentMs) return "current";
  if (age <= delayedMs) return "delayed";
  if (age <= staleMs) return "stale";
  return "unavailable";
}
