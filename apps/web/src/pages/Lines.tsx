import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

interface RouteVM { route_id: string; short_name: string; long_name: string; trips: number; }

// Official GTFS base, generated from the PBH open data (CC-BY).
export default function Lines() {
  const [routes, setRoutes] = useState<RouteVM[]>([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("Carregando base GTFS...");

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/routes.json`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d: RouteVM[]) => { setRoutes(d); setStatus(""); })
      .catch(() => setStatus("Base GTFS local indisponível. Sincronize os dados oficiais da PBH."));
  }, []);

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return routes;
    return routes.filter((r) => r.short_name?.toLowerCase().includes(t) || r.long_name?.toLowerCase().includes(t));
  }, [routes, q]);

  return (
    <div className="card">
      <h2>Linhas</h2>
      <p className="muted">Base oficial GTFS da PBH · {routes.length} linhas</p>
      <input placeholder="Buscar linha ou nome..." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar linha" />
      <p className="muted">{status} {routes.length ? `${filtered.length}/${routes.length} linhas` : ""}</p>
      <div style={{ maxHeight: "60vh", overflow: "auto" }}>
        {filtered.slice(0, 300).map((l) => (
          <div key={l.route_id} style={{ padding: ".4rem 0", borderBottom: "1px solid #eee" }}>
            <Link to={`/lines/${l.route_id}`}><strong>{l.short_name}</strong></Link> — {l.long_name} <span className="muted">({l.trips} viagens)</span>
          </div>
        ))}
      </div>
    </div>
  );
}
