import { withinBH, haversineMeters } from "../geo/geo.js";
import type { VehiclePosition, Provenance, DataFreshness } from "../domain/models.js";

export const PBH_ENDPOINTS = {
  vehiclesJson: "https://temporeal.pbh.gov.br/?param=D",
  vehiclesCsv: "https://temporeal.pbh.gov.br/?param=C",
  lineConversionCsv: "https://ckan.pbh.gov.br/dataset/730aaa4b-d14c-4755-aed6-433cb0ad9430/resource/150bddd0-9a2c-4731-ade9-54aa56717fb6/download/bhtrans_bdlinha.csv",
};

export interface RawPbhRecord {
  EV?: string;
  HR?: string;
  LT?: string;
  LG?: string;
  NV?: string;
  VL?: string;
  NL?: string;
  DG?: string;
  SV?: string;
  DT?: string;
  [k: string]: string | undefined;
}

const num = (s?: string) => {
  if (s == null) return undefined;
  const t = s.trim();
  if (t === "") return undefined;
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
};

export function parseHr(hr?: string): number | undefined {
  if (!hr) return undefined;
  const m = hr.trim().match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (!m) return undefined;
  const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
  const h = Number(m[4]), mi = Number(m[5]), s = Number(m[6]);
  // America/Sao_Paulo (-03:00) fixed offset (PBH). Note DST abolished in BR.
  const utc = Date.UTC(y, mo, d, h + 3, mi, s);
  return Number.isFinite(utc) ? utc : undefined;
}

export function freshnessFor(ageMs: number): DataFreshness {
  if (ageMs < 0) return "invalid";
  if (ageMs <= 2 * 60_000) return "current";
  if (ageMs <= 5 * 60_000) return "delayed";
  if (ageMs <= 10 * 60_000) return "stale";
  return "unavailable";
}

export interface ParsedVehicle {
  sourceVehicleId: string;
  lineCodeRaw: string; // EV or NL
  lat: number;
  lon: number;
  reportedAt: number;
  speedMps?: number;
  bearing?: number;
  directionCode?: number; // 1 ida, 2 volta
  distanceMeters?: number;
}

export function parseRecord(r: RawPbhRecord, now: number): ParsedVehicle | null {
  const lat = num(r.LT);
  const lon = num(r.LG);
  const nv = (r.NV ?? "").trim();
  const reportedAt = parseHr(r.HR);
  if (lat == null || lon == null || !nv || reportedAt == null) return null;
  if (!withinBH({ lat, lon })) return null;
  const age = now - reportedAt;
  if (age > 10 * 60_000 || age < -60_000) return null;
  // NL is the internal line code (converted via bdlinha). EV is NOT used as a
  // line code fallback: real feeds show EV constant per consortium/operator
  // while NL varies per line, so missing NL means an unknown line.
  const lineCode = (r.NL ?? "").trim();
  return {
    sourceVehicleId: nv,
    lineCodeRaw: lineCode,
    lat,
    lon,
    reportedAt,
    speedMps: r.VL != null ? (num(r.VL) ?? 0) / 3.6 : undefined,
    bearing: num(r.DG),
    directionCode: num(r.SV),
    distanceMeters: num(r.DT),
  };
}

export function parseJsonFeed(text: string, now: number): ParsedVehicle[] {
  let data: RawPbhRecord[];
  try { data = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(data)) return [];
  const out: ParsedVehicle[] = [];
  const seen = new Map<string, ParsedVehicle>();
  for (const r of data) {
    const p = parseRecord(r, now);
    if (!p) continue;
    const prev = seen.get(p.sourceVehicleId);
    if (!prev || prev.reportedAt < p.reportedAt) seen.set(p.sourceVehicleId, p);
  }
  return [...seen.values()];
}

/** Raw LOG format from the PBH feed: one record per line as `<K=V;K=V;...>`. */
export function parseLogFeed(text: string, now: number): ParsedVehicle[] {
  const seen = new Map<string, ParsedVehicle>();
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().replace(/^<|>$/g, "");
    if (!t) continue;
    const r: RawPbhRecord = {};
    for (const part of t.split(";")) {
      const i = part.indexOf("=");
      if (i > 0) r[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    }
    const p = parseRecord(r, now);
    if (!p) continue;
    const prev = seen.get(p.sourceVehicleId);
    if (!prev || prev.reportedAt < p.reportedAt) seen.set(p.sourceVehicleId, p);
  }
  return [...seen.values()];
}

export function parseCsvFeed(text: string, now: number): ParsedVehicle[] {
  const lines = text.split(/\r?\n/);
  if (lines.length < 2) return [];
  const header = lines[0].split(";").map((c) => c.trim().toUpperCase());
  const idx = (name: string) => header.indexOf(name);
  const iHR = idx("HR"), iLT = idx("LT"), iLG = idx("LG"), iNV = idx("NV");
  const iVL = idx("VL"), iNL = idx("NL"), iDG = idx("DG"), iSV = idx("SV"), iDT = idx("DT"), iEV = idx("EV");
  if (iHR < 0 || iLT < 0 || iLG < 0 || iNV < 0) return [];
  const seen = new Map<string, ParsedVehicle>();
  for (let n = 1; n < lines.length; n++) {
    const campos = lines[n].split(";");
    if (campos.length < header.length) continue;
    const r: RawPbhRecord = {
      HR: campos[iHR], LT: campos[iLT], LG: campos[iLG], NV: campos[iNV],
      VL: iVL >= 0 ? campos[iVL] : undefined,
      NL: iNL >= 0 ? campos[iNL] : undefined,
      DG: iDG >= 0 ? campos[iDG] : undefined,
      SV: iSV >= 0 ? campos[iSV] : undefined,
      DT: iDT >= 0 ? campos[iDT] : undefined,
      EV: iEV >= 0 ? campos[iEV] : undefined,
    };
    const p = parseRecord(r, now);
    if (!p) continue;
    const prev = seen.get(p.sourceVehicleId);
    if (!prev || prev.reportedAt < p.reportedAt) seen.set(p.sourceVehicleId, p);
  }
  return [...seen.values()];
}

export interface LineConversion { nl: number; line: string; name: string; }

export function parseLineConversionCsv(text: string): LineConversion[] {
  const lines = text.split(/\r?\n/);
  if (lines.length < 2) return [];
  // detect separator
  const sep = lines[0].includes(";") ? ";" : ",";
  const header = lines[0].split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
  const iNum = header.findIndex((h) => /numero/i.test(h));
  const iLin = header.findIndex((h) => /^linha$/i.test(h));
  const iNom = header.findIndex((h) => /nome/i.test(h));
  if (iNum < 0 || iLin < 0) return [];
  const out: LineConversion[] = [];
  for (let n = 1; n < lines.length; n++) {
    if (!lines[n].trim()) continue;
    const campos = lines[n].split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
    const nl = Number(campos[iNum]);
    if (!Number.isFinite(nl)) continue;
    out.push({ nl, line: campos[iLin] ?? "", name: iNom >= 0 ? (campos[iNom] ?? "") : "" });
  }
  return out;
}

export function toVehiclePosition(p: ParsedVehicle, now: number, conversion: Map<number, LineConversion>): { vp: VehiclePosition; line?: { number: string; name: string } } {
  const conv = conversion.get(Number(p.lineCodeRaw));
  const lineNum = conv ? conv.line.split("-")[0] : p.lineCodeRaw;
  const lineName = conv ? conv.name : undefined;
  const age = now - p.reportedAt;
  const freshness = freshnessFor(age);
  const provenance: Provenance = {
    source: "pbh-sumob",
    reportedAt: p.reportedAt,
    receivedAt: now,
    processedAt: now,
    ageMs: age,
    freshness,
    confidence: freshness === "current" ? 0.9 : freshness === "delayed" ? 0.7 : freshness === "stale" ? 0.4 : 0.2,
  };
  const vp: VehiclePosition = {
    id: `veh:${p.sourceVehicleId}`,
    sourceVehicleId: p.sourceVehicleId,
    lineId: conv ? `line:${conv.line}` : (p.lineCodeRaw ? `line:${p.lineCodeRaw}` : undefined),
    lineNumber: lineNum,
    lat: p.lat,
    lon: p.lon,
    bearing: p.bearing,
    speedMps: p.speedMps,
    provenance,
  };
  return { vp, line: conv ? { number: lineNum, name: lineName ?? "" } : undefined };
}
