import { PBH_ENDPOINTS, parseJsonFeed, parseCsvFeed, parseLineConversionCsv, toVehiclePosition } from "@bhbusao/core";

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

let conversionCache: Map<number, any> | null = null;

async function loadConversion(): Promise<Map<number, any>> {
  if (conversionCache) return conversionCache;
  const m = new Map<number, any>();
  try {
    const r = await fetch(PBH_ENDPOINTS.lineConversionCsv);
    if (r.ok) {
      const t = await r.text();
      const { parseLineConversionCsv } = await import("@bhbusao/core");
      for (const c of parseLineConversionCsv(t)) m.set(c.nl, c);
    }
  } catch {}
  conversionCache = m;
  return m;
}

export async function fetchVehicles(): Promise<VehicleVM[]> {
  const conv = await loadConversion();
  const now = Date.now();
  // try JSON first
  let parsed: any[] = [];
  try {
    const r = await fetch(PBH_ENDPOINTS.vehiclesJson);
    if (r.ok) {
      const t = await r.text();
      parsed = parseJsonFeed(t, now);
    }
  } catch {}
  if (parsed.length === 0) {
    try {
      const r = await fetch(PBH_ENDPOINTS.vehiclesCsv);
      if (r.ok) {
        const t = await r.text();
        parsed = parseCsvFeed(t, now);
      }
    } catch {}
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
