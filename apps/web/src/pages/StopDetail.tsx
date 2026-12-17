import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import L from "leaflet";
import { loadRoutes, loadStopRoutes, loadStops } from "../lib/gtfs";
import type { RouteVM, StopVM } from "../lib/gtfs";

export default function StopDetail() {
  const { id } = useParams<{ id: string }>();
  const [stop, setStop] = useState<StopVM | null>(null);
  const [routes, setRoutes] = useState<RouteVM[]>([]);
  const [status, setStatus] = useState("Carregando...");
  const mapRef = useRef<HTMLDivElement>(null);
  const mapObj = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!id) return;
    Promise.all([loadStops(), loadStopRoutes(), loadRoutes()])
      .then(([stops, stopRoutes, allRoutes]) => {
        const s = stops.find((x) => x.stop_id === id) ?? null;
        setStop(s);
        const ids = new Set(stopRoutes[id] ?? []);
        setRoutes(allRoutes.filter((r) => ids.has(r.route_id)));
        setStatus("");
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

  return (
    <div className="card">
      <Link to="/stops">← Paradas</Link>
      <h2>{stop?.name ?? id} {status && <span className="muted">{status}</span>}</h2>
      {stop && (
        <>
          <p className="muted">
            {stop.code ? `Código ${stop.code} · ` : ""}Coordenadas {stop.lat.toFixed(6)}, {stop.lon.toFixed(6)}
          </p>
          <div ref={mapRef} className="map" style={{ height: "40vh", marginBottom: "1rem" }} />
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
