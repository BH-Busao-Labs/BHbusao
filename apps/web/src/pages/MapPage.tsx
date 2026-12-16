import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { fetchVehicles } from "../lib/data";

export default function MapPage() {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const [status, setStatus] = useState("Carregando...");
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!ref.current || mapRef.current) return;
    const map = L.map(ref.current).setView([-19.9167, -43.9345], 12);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap contributors",
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; };
  }, []);

  async function load() {
    setStatus("Buscando veículos...");
    try {
      const vs = await fetchVehicles();
      const layer = layerRef.current;
      if (layer) {
        layer.clearLayers();
        for (const v of vs) {
          L.circleMarker([v.lat, v.lon], { radius: 6, color: v.freshness === "current" ? "#1e6fbf" : "#999" })
            .bindPopup(`Veículo ${v.sourceVehicleId}<br/>Linha ${v.lineNumber ?? "?"}<br/>Idade ${Math.round(v.ageMs / 1000)}s<br/>${v.freshness}`)
            .addTo(layer);
        }
      }
      setCount(vs.length);
      setStatus(vs.length ? `${vs.length} veículos` : "Nenhum veículo (fonte pode estar indisponível)");
    } catch (e) {
      setStatus("Erro: " + String(e));
    }
  }

  useEffect(() => { load(); const id = setInterval(load, 30000); return () => clearInterval(id); }, []);

  return (
    <div className="card">
      <h2>Mapa — Belo Horizonte</h2>
      <div className="row"><span className="muted">{status}</span><button onClick={load}>Atualizar</button><span className="muted">{count} marcadores</span></div>
      <div ref={ref} className="map" />
    </div>
  );
}
