import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import L from "leaflet";
import { apiFetch } from "../lib/bridge";
import { fmtSec, loadLineDetails, loadStops } from "../lib/gtfs";
import type { DirectionDetail, StopVM } from "../lib/gtfs";

interface Leg {
  tripId: string; boardStop: string; alightStop: string; dep: number; arr: number;
  route: { route_id: string; short_name: string; long_name: string; direction: number } | null;
  boardStopName: string | null; alightStopName: string | null;
}
interface Journey { legs: Leg[]; arrivalSec: number; rides: number; transfers: number; }

function todayBrt(): string {
  const d = new Date(Date.now() - 3 * 3600 * 1000);
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

export default function Trip() {
  const [stops, setStops] = useState<StopVM[]>([]);
  const [originQ, setOriginQ] = useState("");
  const [destQ, setDestQ] = useState("");
  const [origin, setOrigin] = useState<StopVM | null>(null);
  const [dest, setDest] = useState<StopVM | null>(null);
  const [date, setDate] = useState(todayBrt());
  const [time, setTime] = useState("08:00");
  const [journey, setJourney] = useState<Journey | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const mapObj = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => { loadStops().then(setStops).catch(() => {}); }, []);

  useEffect(() => {
    if (!mapRef.current || mapObj.current) return;
    const map = L.map(mapRef.current).setView([-19.9167, -43.9345], 12);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap" }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapObj.current = map;
    return () => { map.remove(); mapObj.current = null; };
  }, []);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!journey) return;
    (async () => {
      try {
        const details = await loadLineDetails();
        const stopById = new Map(stops.map((s) => [s.stop_id, s]));
        const pts: [number, number][] = [];
        for (const leg of journey.legs) {
          const dirs: DirectionDetail[] = leg.route ? details[leg.route.route_id] ?? [] : [];
          const dir = dirs.find((d) => d.direction === leg.route!.direction) ?? dirs[0];
          if (dir && dir.shape.length > 1) {
            L.polyline(dir.shape, { color: "#0b55a1", weight: 4 }).addTo(layer);
            pts.push(...dir.shape);
          }
          const from = stopById.get(leg.boardStop);
          const to = stopById.get(leg.alightStop);
          if (from) L.circleMarker([from.lat, from.lon], { radius: 5, color: "#1b8a3a" }).bindPopup(`Embarque: ${from.name}`).addTo(layer);
          if (to) L.circleMarker([to.lat, to.lon], { radius: 5, color: "#c62828" }).bindPopup(`Desembarque: ${to.name}`).addTo(layer);
        }
        if (pts.length > 0) mapObj.current?.fitBounds(L.latLngBounds(pts), { padding: [20, 20] });
      } catch { /* map stays empty; journey list remains */ }
    })();
  }, [journey, stops]);

  const originMatches = useMemo(() => originQ.length < 3 ? [] : stops.filter((s) => s.name.toLowerCase().includes(originQ.toLowerCase())).slice(0, 8), [originQ, stops]);
  const destMatches = useMemo(() => destQ.length < 3 ? [] : stops.filter((s) => s.name.toLowerCase().includes(destQ.toLowerCase())).slice(0, 8), [destQ, stops]);

  async function plan() {
    if (!origin || !dest) { setMsg("Selecione origem e destino a partir da pesquisa de paradas."); return; }
    if (!/^\d{8}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) { setMsg("Data deve ser AAAAMMDD e hora HH:MM."); return; }
    setBusy(true); setMsg(""); setJourney(null);
    try {
      const r = await apiFetch(`/plan?origin=${origin.stop_id}&dest=${dest.stop_id}&date=${date}&time=${time}`);
      if (!r) { setMsg("O planejador com horários reais requer o app instalado (Android/Desktop) ou o serviço local — não há backend no site estático."); return; }
      const data = await r.json();
      if (!r.ok) {
        setMsg(data.error === "no_service" ? "Nenhum serviço opera nesta data." : `Erro: ${data.error}`);
        return;
      }
      setElapsed(data.elapsedMs ?? null);
      if (!data.journey) { setMsg("Nenhuma conexão possível para origem, destino e horário escolhidos."); return; }
      setJourney(data.journey);
      try {
        const h = JSON.parse(localStorage.getItem("tripHistory") || "[]");
        h.unshift({ origin: origin.name, dest: dest.name, date, time, at: Date.now() });
        localStorage.setItem("tripHistory", JSON.stringify(h.slice(0, 20)));
      } catch {}
    } catch {
      setMsg("Falha ao consultar o serviço local de planejamento.");
    } finally { setBusy(false); }
  }

  return (
    <div className="card">
      <h2>Planejar viagem</h2>
      <label htmlFor="origin">Origem (parada)</label>
      <input id="origin" placeholder="Digite o nome da parada..." value={origin ? `${origin.name} (${origin.stop_id})` : originQ}
        onChange={(e) => { setOrigin(null); setOriginQ(e.target.value); }} />
      {!origin && originMatches.map((s) => <button key={s.stop_id} className="muted" style={{ display: "block", background: "transparent", color: "var(--accent)", padding: ".2rem 0" }} onClick={() => setOrigin(s)}>{s.name}</button>)}
      <label htmlFor="dest">Destino (parada)</label>
      <input id="dest" placeholder="Digite o nome da parada..." value={dest ? `${dest.name} (${dest.stop_id})` : destQ}
        onChange={(e) => { setDest(null); setDestQ(e.target.value); }} />
      {!dest && destMatches.map((s) => <button key={s.stop_id} className="muted" style={{ display: "block", background: "transparent", color: "var(--accent)", padding: ".2rem 0" }} onClick={() => setDest(s)}>{s.name}</button>)}
      <div className="row" style={{ marginTop: ".75rem" }}>
        <input aria-label="Data (AAAAMMDD)" value={date} onChange={(e) => setDate(e.target.value)} style={{ maxWidth: 140 }} />
        <input aria-label="Horário (HH:MM)" value={time} onChange={(e) => setTime(e.target.value)} style={{ maxWidth: 100 }} />
        <button onClick={plan} disabled={busy}>{busy ? "Planejando..." : "Planejar"}</button>
      </div>
      {msg && <p className="muted" role="status">{msg}</p>}
      {journey && (
        <>
          <p className="muted">Chegada {fmtSec(journey.arrivalSec)} · {journey.transfers} transbordo(s) · horários programados (GTFS oficial){elapsed != null ? ` · consulta ${elapsed} ms` : ""}</p>
          <div ref={mapRef} className="map" style={{ height: "40vh", margin: "1rem 0" }} />
          <ol>
            {journey.legs.map((leg, i) => (
              <li key={i}>
                <strong>{leg.route ? `${leg.route.short_name} — ${leg.route.long_name}` : leg.tripId}</strong>
                <div><Link to={`/stops/${leg.boardStop}`}>{leg.boardStopName ?? leg.boardStop}</Link> {fmtSec(leg.dep)} → <Link to={`/stops/${leg.alightStop}`}>{leg.alightStopName ?? leg.alightStop}</Link> {fmtSec(leg.arr)}</div>
                {leg.route && <div><Link to={`/lines/${leg.route.route_id}`}>Ver linha</Link> · viagem {leg.tripId}</div>}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
