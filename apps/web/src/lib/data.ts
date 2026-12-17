import { PBH_ENDPOINTS, parseJsonFeed, parseCsvFeed, parseLineConversionCsv, toVehiclePosition } from "@bhbusao/core";
import { localFetch } from "./bridge";

export interface VehicleVM {
  id: string;
  sourceVehicleId: string;
  lineNumber?: string;
  lat: number;
  lon: number;
  reportedAt: number;
  ageMs: number;
  freshness: string;
  confidence: number;
}

export interface LineVM { nl: number; line: string; name: string; }

interface Envelope {
  source?: string;
  fetchedAt?: number;
  stale?: boolean;
  data?: unknown;
}

let conversionCache: Map<number, any> | null = null;

async function loadConversion(): Promise<Map<number, any>> {
  if (conversionCache) return conversionCache;
  const m = new Map<number, any>();
  try {
    const local = await localFetch("/transport/lines");
    if (local && local.ok) {
      const env = (await local.json()) as Envelope;
      for (const c of (env.data as any[]) ?? []) m.set(Number(c.nl), c);
    } else {
      const r = await fetch(PBH_ENDPOINTS.lineConversionCsv);
      if (r.ok) {
        const t = await r.text();
        for (const c of parseLineConversionCsv(t)) m.set(c.nl, c);
      }
    }
  } catch {}
  conversionCache = m;
  return m;
}

export async function fetchLines(): Promise<LineVM[]> {
  const local = await localFetch("/transport/lines").catch(() => null);
  if (local && local.ok) {
    const env = (await local.json()) as Envelope;
    return ((env.data as LineVM[]) ?? []).map((c) => ({ nl: Number(c.nl), line: String(c.line), name: String(c.name) }));
  }
  const r = await fetch(PBH_ENDPOINTS.lineConversionCsv);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const text = await r.text();
  return parseLineConversionCsv(text);
}

export async function fetchVehicles(): Promise<VehicleVM[]> {
  const conv = await loadConversion();
  const now = Date.now();
  let parsed: any[] = [];

  // Prefer the secured loopback server on Android; fall back to the public endpoint.
  const local = await localFetch("/transport/vehicles").catch(() => null);
  if (local && local.ok) {
    const env = (await local.json()) as Envelope;
    parsed = parseJsonFeed(JSON.stringify(env.data ?? []), now);
  } else {
    try {
      const r = await fetch(PBH_ENDPOINTS.vehiclesJson);
      if (r.ok) parsed = parseJsonFeed(await r.text(), now);
    } catch {}
    if (parsed.length === 0) {
      try {
        const r = await fetch(PBH_ENDPOINTS.vehiclesCsv);
        if (r.ok) parsed = parseCsvFeed(await r.text(), now);
      } catch {}
    }
  }

  const vms: VehicleVM[] = [];
  for (const p of parsed) {
    const { vp } = toVehiclePosition(p, now, conv);
    vms.push({
      id: vp.id,
      sourceVehicleId: vp.sourceVehicleId,
      lineNumber: vp.lineNumber,
      lat: vp.lat,
      lon: vp.lon,
      reportedAt: vp.provenance.reportedAt,
      ageMs: vp.provenance.ageMs,
      freshness: vp.provenance.freshness,
      confidence: vp.provenance.confidence,
    });
  }
  return vms;
}
