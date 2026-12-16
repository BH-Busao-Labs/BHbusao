// Canonical domain models for BH Busão (Belo Horizonte/MG)

export type DataSourceKind = "pbh-sumob" | "gtfs-static" | "gtfs-rt" | "bhbusao-estimate" | "user";

export type DataFreshness = "current" | "delayed" | "stale" | "invalid" | "incomplete" | "unavailable";

export interface Provenance {
  source: DataSourceKind;
  reportedAt: number; // epoch ms reported by source
  receivedAt: number; // epoch ms received
  processedAt: number; // epoch ms processed
  ageMs: number;
  freshness: DataFreshness;
  confidence: number; // 0..1
}

export interface Line {
  id: string; // internal canonical id
  sourceId: string; // id in source
  number: string; // official number
  name: string;
  origin: string;
  destination: string;
  serviceType: "convencional" | "move" | "alimentador" | "suplementar" | "unknown";
  operator?: string;
  provenance: Provenance;
}

export interface Stop {
  id: string;
  sourceId: string;
  code: string;
  name: string;
  address?: string;
  street?: string;
  neighborhood?: string;
  regional?: string;
  lat: number;
  lon: number;
  accessibility?: { shelter?: boolean; seats?: boolean; ramp?: boolean; infoPanel?: boolean };
  provenance: Provenance;
}

export interface Itinerary {
  id: string;
  lineId: string;
  direction: "ida" | "volta" | "circular";
  shape: Array<{ lat: number; lon: number }>;
  stops: string[]; // stop ids in order
  distanceMeters?: number;
  durationSeconds?: number;
  provenance: Provenance;
}

export interface Schedule {
  id: string;
  lineId: string;
  itineraryId: string;
  dayType: "weekday" | "saturday" | "sunday" | "holiday";
  departures: number[]; // minutes since midnight (may exceed 1440)
  firstDeparture?: number;
  lastDeparture?: number;
  provenance: Provenance;
}

export interface VehiclePosition {
  id: string; // internal
  sourceVehicleId: string;
  lineId?: string;
  lineNumber?: string;
  tripId?: string;
  direction?: "ida" | "volta" | "circular";
  destination?: string;
  lat: number;
  lon: number;
  bearing?: number;
  speedMps?: number;
  nextStopId?: string;
  previousStopId?: string;
  progress?: number; // 0..1 along itinerary
  provenance: Provenance;
}

export interface Alert {
  id: string;
  lineId?: string;
  stopId?: string;
  title: string;
  description: string;
  severity: "info" | "warning" | "critical";
  startAt?: number;
  endAt?: number;
  provenance: Provenance;
}

export interface TripPlan {
  id: string;
  origin: { lat: number; lon: number; label?: string };
  destination: { lat: number; lon: number; label?: string };
  alternatives: TripAlternative[];
  computedAt: number;
}

export interface TripAlternative {
  id: string;
  legs: TripLeg[];
  totalDurationSeconds: number;
  walkMeters: number;
  transfers: number;
  confidence: number;
}

export interface TripLeg {
  type: "walk" | "ride";
  lineId?: string;
  fromStopId?: string;
  toStopId?: string;
  from: { lat: number; lon: number };
  to: { lat: number; lon: number };
  distanceMeters: number;
  durationSeconds: number;
  departureTime?: number;
  arrivalTime?: number;
}

export interface Favorite {
  id: string;
  kind: "line" | "stop" | "place" | "query";
  refId: string;
  label: string;
  createdAt: number;
}

export interface HistoryEntry {
  id: string;
  kind: "search" | "trip";
  query: string;
  createdAt: number;
  payload?: unknown;
}

export interface AppSettings {
  theme: "light" | "dark" | "system";
  language: string;
  locationConsent: boolean;
  autoSync: boolean;
  syncIntervalSeconds: number;
  aiEnabled: boolean;
}
