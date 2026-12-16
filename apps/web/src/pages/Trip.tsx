import { useState } from "react";

export default function Trip() {
  const [origin, setOrigin] = useState("");
  const [dest, setDest] = useState("");
  const [result, setResult] = useState("");
  function plan() {
    setResult("Planejamento requer base GTFS e mapa viário de Belo Horizonte. Funcionalidade em desenvolvimento (motor de transporte em packages/core).");
  }
  return (
    <div className="card">
      <h2>Planejar viagem</h2>
      <div className="row"><input placeholder="Origem (endereço ou coordenadas)" value={origin} onChange={(e) => setOrigin(e.target.value)} /></div>
      <div className="row"><input placeholder="Destino" value={dest} onChange={(e) => setDest(e.target.value)} /></div>
      <button onClick={plan}>Planejar</button>
      {result && <p className="muted">{result}</p>}
    </div>
  );
}
