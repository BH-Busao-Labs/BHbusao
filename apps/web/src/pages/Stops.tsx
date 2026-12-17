import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

interface StopVM { stop_id: string; code: string; name: string; lat: number; lon: number; }

export default function Stops() {
  const [stops, setStops] = useState<StopVM[]>([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("Carregando paradas...");

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/stops.json`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d: StopVM[]) => { setStops(d); setStatus(""); })
      .catch(() => setStatus("Base de paradas indisponível. Sincronize os dados oficiais da PBH."));
  }, []);

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return stops;
    return stops.filter((s) => s.name.toLowerCase().includes(t) || s.code?.includes(t));
  }, [stops, q]);

  return (
    <div className="card">
      <h2>Paradas</h2>
      <p className="muted">Base oficial GTFS da PBH · {stops.length} paradas</p>
      <input placeholder="Buscar parada ou código..." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar parada" />
      <p className="muted">{status} {stops.length ? `${filtered.length}/${stops.length} paradas` : ""}</p>
      <div style={{ maxHeight: "60vh", overflow: "auto" }}>
        {filtered.slice(0, 300).map((s) => (
          <div key={s.stop_id} style={{ padding: ".4rem 0", borderBottom: "1px solid #eee" }}>
            <Link to={`/stops/${s.stop_id}`}><strong>{s.name}</strong></Link>
            {s.code ? <span className="muted"> · código {s.code}</span> : null}
            <div className="muted">{s.lat.toFixed(5)}, {s.lon.toFixed(5)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
