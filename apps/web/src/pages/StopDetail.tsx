import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import L from "leaflet";
import { apiFetch } from "../lib/bridge";
import { fmtSec, isFavorite, loadRoutes, loadStopRoutes, loadStops, toggleFavorite } from "../lib/gtfs";
import type { RouteVM, StopVM } from "../lib/gtfs";

interface Departure { dep: number; trip_id: string; direction: number; headsign: string; route_id: string; short_name: string; long_name: string; }

function todayBrt(): string {
  const d = new Date(Date.now() - 3 * 3600 * 1000);
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

export default function StopDetail() {
  const { id } = useParams<{ id: string }>();
  const [stop, setStop] = useState<StopVM | null>(null);
  const [routes, setRoutes] = useState<RouteVM[]>([]);
  const [status, setStatus] = useState("Carregando...");
  const [fav, setFav] = useState(false);
  const [deps, setDeps] = useState<Departure[] | null>(null);
  const [depMsg, setDepMsg] = useState("");
  const [date, setDate] = useState(todayBrt());
  const [time, setTime] = useState("08:00");
  const mapRef = useRef<HTMLDivElement>(null);
  const mapObj = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!id) return;
    Promise.all([loadStops(), loadStopRoutes(), loadRoutes()])
      .then(([stops, stopRoutes, allRoutes]) => {
        setStop(stops.find((x) => x.stop_id === id) ?? null);
        const ids = new Set(stopRoutes[id] ?? []);
        setRoutes(allRoutes.filter((r) => ids.has(r.route_id)));
        setStatus("");
        setFav(isFavorite("stop", id));
      })
      .catch(() => setStatus("Base GTFS local indisponível."));
  }, [id]);

  useEffect(() => {
    if (!stop || !mapRef.current || mapObj.current) return;
    const map = L.map(mapRef.current).setView([stop.lat, stop.lon], 16);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap" }).addTo(map);
    L.marker([stop.lat, stop.lon]).addTo(map).bindPopup(stop.name);
    mapObj.current = map;
  }, [stop]);

  async function loadDepartures() {
    if (!id) return;
    setDepMsg("Consultando...");
    const r = await apiFetch(`/stops/${id}/departures?date=${date}&time=${time}&limit=15`).catch(() => null);
    if (!r) { setDepMsg("As próximas partidas com horários reais requerem o app instalado (Android/Desktop) ou o serviço local."); setDeps(null); return; }
    const data = await r.json();
    if (!r.ok) { setDepMsg(data.error === "no_service" ? "Nenhum serviço opera nesta data." : `Erro: ${data.error}`); setDeps(null); return; }
    setDeps(data.rows ?? []);
    setDepMsg((data.rows ?? []).length === 0 ? "Nenhuma partida programada encontrada." : "Horários programados (GTFS oficial).");
  }

  return (
    <div className="card">
      <Link to="/stops">← Paradas</Link>
      <h2>{stop?.name ?? id} {status && <span className="muted">{status}</span>}</h2>
      {stop && <button onClick={() => { if (!id) return; toggleFavorite("stop", id, stop.name); setFav(isFavorite("stop", id)); }} aria-pressed={fav}>{fav ? "★ Remover dos favoritos" : "☆ Favoritar parada"}</button>}
      {stop && (
        <>
          <p className="muted">{stop.code ? `Código ${stop.code} · ` : ""}Coordenadas {stop.lat.toFixed(6)}, {stop.lon.toFixed(6)}</p>
          <div ref={mapRef} className="map" style={{ height: "35vh", marginBottom: "1rem" }} />
          <h3>Próximas partidas programadas</h3>
          <div className="row">
            <input aria-label="Data (AAAAMMDD)" value={date} onChange={(e) => setDate(e.target.value)} style={{ maxWidth: 140 }} />
            <input aria-label="Horário (HH:MM)" value={time} onChange={(e) => setTime(e.target.value)} style={{ maxWidth: 100 }} />
            <button onClick={loadDepartures}>Consultar</button>
          </div>
          {depMsg && <p className="muted" role="status">{depMsg}</p>}
          {deps && deps.length > 0 && (
            <ul>
              {deps.map((d) => (
                <li key={`${d.trip_id}-${d.dep}`}>
                  <strong>{fmtSec(d.dep)}</strong> · <Link to={`/lines/${d.route_id}`}>{d.short_name}</Link> {d.long_name} · {d.direction === 0 ? "ida" : "volta"} · {d.headsign}
                </li>
              ))}
            </ul>
          )}
          <h3>Linhas atendidas ({routes.length})</h3>
          <ul>
            {routes.map((r) => (
              <li key={r.route_id}><Link to={`/lines/${r.route_id}`}>{r.short_name} — {r.long_name}</Link></li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
