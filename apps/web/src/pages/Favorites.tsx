import { useEffect, useState } from "react";
export default function Favorites() {
  const [items, setItems] = useState<string[]>([]);
  useEffect(() => { setItems(JSON.parse(localStorage.getItem("fav") || "[]")); }, []);
  return (
    <div className="card">
      <h2>Favoritos</h2>
      {items.length === 0 && <p className="muted">Nenhum favorito ainda.</p>}
      {items.map((x, i) => <div key={i}>{x}</div>)}
    </div>
  );
}
