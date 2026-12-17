import { useState } from "react";
import { planTrip, nearestStops } from "@bhbusao/core";
import type { PlannerData } from "@bhbusao/core";

// Minimal in-memory planner data. In production this comes from the synced GTFS base.
const data: PlannerData = { stops: new Map(), lines: new Map(), itineraries: new Map(), schedules: [] };

export default function Trip() {
  const [origin, setOrigin] = useState("");
  const [dest, setDest] = useState("");
  const [result, setResult] = useState("");
  function plan() {
    const o = origin.split(",").map((x) => Number(x.trim()));
    const d = dest.split(",").map((x) => Number(x.trim()));
    if (o.length !== 2 || d.length !== 2 || o.some(isNaN) || d.some(isNaN)) {
      setResult("Informe origem e destino como 'lat,lon' (ex: -19.9167,-43.9345).");
      return;
    }
    const plan = planTrip(data, { lat: o[0], lon: o[1] }, { lat: d[0], lon: d[1] });
    const alt = plan.alternatives[0];
    setResult(
      `Duração estimada: ${Math.round(alt.totalDurationSeconds / 60)} min · ` +
        `caminhada: ${Math.round(alt.walkMeters)} m · transbordos: ${alt.transfers}. ` +
        `Confiança ${Math.round(alt.confidence * 100)}% (base local).`,
    );
  }
  return (
    <div className="card">
      <h2>Planejar viagem</h2>
      <div className="row"><input placeholder="Origem (lat,lon)" value={origin} onChange={(e) => setOrigin(e.target.value)} /></div>
      <div className="row"><input placeholder="Destino (lat,lon)" value={dest} onChange={(e) => setDest(e.target.value)} /></div>
      <button onClick={plan}>Planejar</button>
      {result && <p className="muted">{result}</p>}
      <p className="muted">O planejador usa o núcleo compartilhado (`packages/core`). Resultados dependem da base GTFS sincronizada.</p>
    </div>
  );
}
