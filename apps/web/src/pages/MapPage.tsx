import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import L from "leaflet";
import { apiFetch } from "../lib/bridge";

interface LiveVehicle {
  id: string; lineCode: string | null; line: string | null; lineName: string | null;
  lat: number; lon: number; bearing: number | null; speedKmh: number | null;
  reportedAt: number; ageMs: number; freshness: string;
}

const FRESHNESS: Record<string, { label: string; hint: string }> = {
  current: { label: "Atual", hint: "Posição recente do feed oficial." },
  delayed: { label: "Atrasada", hint: "A medição tem atraso; pode não refletir o instante atual." },
  stale: { label: "Antiga", hint: "Última posição conhecida — não é uma posição ao vivo." },
  unavailable: { label: "Indisponível", hint: "Sem posição válida no momento; exibindo a última conhecida, se houver." },
};

function freshnessInfo(state: string) {
  return FRESHNESS[state] ?? { label: state, hint: "Estado de atualização não reconhecido." };
}

function formatAge(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return `${s} s`;
  const min = Math.round(s / 60);
  if (min < 90) return `${min} min`;
  const h = Math.floor(min / 60), rest = min % 60;
  return `${h} h ${String(rest).padStart(2, "0")} min`;
}

export default function MapPage() {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const [status, setStatus] = useState("Carregando...");
  const [vehicles, setVehicles] = useState<LiveVehicle[]>([]);
  const [lineFilter, setLineFilter] = useState("");
  const [selected, setSelected] = useState<LiveVehicle | null>(null);

  useEffect(() => {
    if (!ref.current || mapRef.current) return;
    const map = L.map(ref.current).setView([-19.9167, -43.9345], 12);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap contributors" }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; };
  }, []);

  async function load() {
    setStatus("Buscando veículos...");
    const r = await apiFetch("/vehicles").catch(() => null);
    if (!r) { setStatus("Posições em tempo real requerem o serviço local (app instalado) — o site estático não consulta o feed diretamente."); setVehicles([]); return; }
    const data = await r.json();
    if (!r.ok) { setStatus(`Feed PBH indisponível: ${data.detail ?? data.error}`); setVehicles([]); return; }
    setVehicles(data.vehicles ?? []);
    setStatus(data.available ? `${data.count} veículos (feed ${data.feed})` : `Feed PBH indisponível: ${data.error ?? "sem dados"}`);
  }

  useEffect(() => { load(); const id = setInterval(load, 30000); return () => clearInterval(id); }, []);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();
    const t = lineFilter.trim().toLowerCase();
    for (const v of vehicles) {
      if (t && !(v.line ?? "").toLowerCase().includes(t) && !(v.lineCode ?? "").includes(t)) continue;
      const color = v.freshness === "current" ? "#0b55a1" : v.freshness === "delayed" ? "#faab01" : "#888";
      L.circleMarker([v.lat, v.lon], { radius: 6, color, fillOpacity: 0.9 })
        .on("click", () => setSelected(v))
        .bindTooltip(`${v.line ?? "linha ?"} · ${v.id}`)
        .addTo(layer);
    }
  }, [vehicles, lineFilter]);

  const selectedFreshness = selected ? freshnessInfo(selected.freshness) : null;

  return (
    <div className="card">
      <h2>Mapa — Belo Horizonte</h2>
      <div className="row">
        <span className="muted" role="status">{status}</span>
        <button onClick={load}>Atualizar</button>
        <input placeholder="Filtrar por linha" value={lineFilter} onChange={(e) => setLineFilter(e.target.value)} style={{ maxWidth: 160 }} aria-label="Filtrar por linha" />
      </div>
      <div ref={ref} className="map" />
      {selected && (
        <div className="card" style={{ marginTop: "1rem" }} role="region" aria-label="Detalhes do veículo">
          <h3>Veículo {selected.id}</h3>
          {selectedFreshness && (
            <p>
              <strong>Estado:</strong> {selectedFreshness.label} · <strong>Idade:</strong> {formatAge(selected.ageMs)}
              {selected.freshness !== "current" && <span className="muted"> ({selectedFreshness.hint})</span>}
            </p>
          )}
          <p><strong>Linha:</strong> {selected.line ?? "não identificada"} {selected.lineName ? `— ${selected.lineName}` : ""} {selected.lineCode ? <span className="muted">(código NL {selected.lineCode})</span> : null}</p>
          <p><strong>Posição:</strong> {selected.lat.toFixed(6)}, {selected.lon.toFixed(6)}</p>
          <p><strong>Direção:</strong> {selected.bearing != null ? `${Math.round(selected.bearing)}°` : "não disponível"} · <strong>Velocidade:</strong> {selected.speedKmh != null ? `${selected.speedKmh} km/h` : "não disponível"}</p>
          <p><strong>Medição:</strong> {new Date(selected.reportedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</p>
          <p className="muted">Fonte: PBH/SUMOB (posição oficial). {selected.freshness !== "current" ? "Esta é a última posição conhecida, não uma posição ao vivo." : ""} {selected.lineCode && selected.line ? <Link to={`/lines`}>ver linhas</Link> : null}</p>
          <button onClick={() => setSelected(null)}>Fechar</button>
        </div>
      )}
    </div>
  );
}
