import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { loadFavorites, toggleFavorite } from "../lib/gtfs";
import type { FavoriteVM } from "../lib/gtfs";

interface TripHist { origin: string; dest: string; date: string; time: string; at: number; }

export default function Favorites() {
  const [favs, setFavs] = useState<FavoriteVM[]>([]);
  const [hist, setHist] = useState<TripHist[]>([]);

  useEffect(() => {
    setFavs(loadFavorites());
    try { setHist(JSON.parse(localStorage.getItem("tripHistory") || "[]")); } catch { setHist([]); }
  }, []);

  function remove(f: FavoriteVM) {
    setFavs(toggleFavorite(f.kind, f.id, f.label));
  }
  function clearHistory() {
    localStorage.removeItem("tripHistory");
    setHist([]);
  }

  return (
    <div className="card">
      <h2>Favoritos</h2>
      {favs.length === 0 && <p className="muted">Nenhum favorito. Use os botões ☆ nas páginas de linhas e paradas.</p>}
      <ul>
        {favs.map((f) => (
          <li key={`${f.kind}:${f.id}`}>
            {f.kind === "line" ? <Link to={`/lines/${f.id}`}>Linha {f.label}</Link> : <Link to={`/stops/${f.id}`}>Parada {f.label}</Link>}
            {" "}<button onClick={() => remove(f)} aria-label={`Remover ${f.label} dos favoritos`}>Remover</button>
          </li>
        ))}
      </ul>
      <h2>Histórico de viagens</h2>
      {hist.length === 0 ? <p className="muted">Nenhuma viagem planejada ainda.</p> : (
        <>
          <button onClick={clearHistory}>Limpar histórico</button>
          <ul>
            {hist.map((h, i) => (
              <li key={i}>{h.origin} → {h.dest} · {h.date} {h.time} <span className="muted">({new Date(h.at).toLocaleString("pt-BR")})</span></li>
            ))}
          </ul>
        </>
      )}
      <p className="muted">Favoritos e histórico ficam somente neste dispositivo e nunca são enviados a servidores.</p>
    </div>
  );
}
