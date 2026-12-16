import { useEffect, useState } from "react";
import { fetchVehicles } from "../lib/data";

export default function Home() {
  const [count, setCount] = useState(0);
  const [status, setStatus] = useState("...");
  useEffect(() => {
    fetchVehicles().then((v) => { setCount(v.length); setStatus(v.length ? "Dados em tempo real disponíveis" : "Fonte indisponível ou sem dados"); }).catch(() => setStatus("Erro"));
  }, []);
  return (
    <div>
      <div className="card">
        <h1>BH Busão</h1>
        <p>Transporte público de Belo Horizonte/MG em tempo real, local-first, open source.</p>
        <p className="muted">{status} · {count} veículos</p>
      </div>
      <div className="card">
        <h3>Atalhos</h3>
        <div className="row">
          <a href="/map">Mapa</a> · <a href="/lines">Linhas</a> · <a href="/stops">Paradas</a> · <a href="/trip">Viagens</a>
        </div>
      </div>
    </div>
  );
}
