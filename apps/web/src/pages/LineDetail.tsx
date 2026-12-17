import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import L from "leaflet";
import { fmtSec, isFavorite, loadLineDetails, loadRoutes, loadStops, toggleFavorite } from "../lib/gtfs";
import type { DirectionDetail, RouteVM, StopVM } from "../lib/gtfs";

export default function LineDetail() {
  const { id } = useParams<{ id: string }>();
  const [route, setRoute] = useState<RouteVM | null>(null);
  const [dirs, setDirs] = useState<DirectionDetail[]>([]);
  const [stops, setStops] = useState<Map<string, StopVM>>(new Map());
  const [sel, setSel] = useState(0);
  const [status, setStatus] = useState("Carregando...");
  const [fav, setFav] = useState(false);
  const mapRef = useRef<HTMLDivElement>(null);
  const mapObj = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!id) return;
    Promise.all([loadRoutes(), loadLineDetails(), loadStops()])
      .then(([routes, details, st]) => {
        setRoute(routes.find((r) => r.route_id === id) ?? null);
        setDirs(details[id] ?? []);
        setStops(new Map(st.map((s) => [s.stop_id, s])));
        setStatus("");
        setFav(isFavorite("line", id));
      })
      .catch(() => setStatus("Base GTFS local indisponível."));
  }, [id]);

  useEffect(() => {
    if (!mapRef.current || mapObj.current) return;
    const map = L.map(mapRef.current).setView([-19.9167, -43.9345], 12);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap" }).addTo(map);
    layer.current = L.layerGroup().addTo(map);
    mapObj.current = map;
    return () => { map.remove(); mapObj.current = null; };
  }, []);

  useEffect(() => {
    const l = layer.current;
    if (!l) return;
    l.clearLayers();
    const d = dirs[sel];
    if (!d) return;
    if (d.shape.length > 1) {
      L.polyline(d.shape, { color: "#0b55a1", weight: 4 }).addTo(l);
    }
    for (const sid of d.stops) {
      const s = stops.get(sid);
      if (s) L.circleMarker([s.lat, s.lon], { radius: 4, color: "#faab01" }).bindPopup(s.name).addTo(l);
    }
    if (d.shape.length > 0) mapObj.current?.fitBounds(L.latLngBounds(d.shape as any), { padding: [20, 20] });
  }, [dirs, sel, stops]);

  const d = dirs[sel];
  return (
    <div className="card">
      <Link to="/lines">← Linhas</Link>
      <h2>{route ? `${route.short_name} — ${route.long_name}` : id} {status && <span className="muted">{status}</span>}</h2>
      <button onClick={() => { if (!id) return; setFav(isFavorite("line", id)); toggleFavorite("line", id, route ? `${route.short_name} — ${route.long_name}` : id); setFav(isFavorite("line", id)); }} aria-pressed={fav}>{fav ? "★ Remover dos favoritos" : "☆ Favoritar linha"}</button>
      {dirs.length > 1 && (
        <div className="row" style={{ marginBottom: ".5rem" }}>
          {dirs.map((x, i) => (
            <button key={i} onClick={() => setSel(i)} aria-pressed={i === sel}>
              {x.direction === 0 ? "Ida" : "Volta"} {x.headsign ? `· ${x.headsign}` : ""}
            </button>
          ))}
        </div>
      )}
      {d && (
        <>
          <p className="muted">
            Primeira partida {fmtSec(d.firstSec)} · última {fmtSec(d.lastSec)} · {d.stops.length} paradas
          </p>
          <div ref={mapRef} className="map" style={{ height: "45vh", marginBottom: "1rem" }} />
          <h3>Paradas</h3>
          <ol>
            {d.stops.map((sid, i) => {
              const s = stops.get(sid);
              return (
                <li key={`${sid}-${i}`}>
                  <Link to={`/stops/${sid}`}>{s?.name ?? sid}</Link>
                </li>
              );
            })}
          </ol>
        </>
      )}
      {dirs.length === 0 && !status && <p className="muted">Sem detalhes para esta linha.</p>}
    </div>
  );
}
