import { useEffect, useState } from "react";
import { PBH_ENDPOINTS, parseLineConversionCsv } from "@bhbusao/core";

interface Lc { nl: number; line: string; name: string; }

export default function Lines() {
  const [lines, setLines] = useState<Lc[]>([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("Carregando...");
  useEffect(() => {
    fetch(PBH_ENDPOINTS.lineConversionCsv).then((r) => r.text()).then((t) => {
      setLines(parseLineConversionCsv(t));
      setStatus("");
    }).catch(() => setStatus("Não foi possível carregar a tabela de linhas (fonte pode estar indisponível)."));
  }, []);
  const filtered = lines.filter((l) => !q || l.line.includes(q) || l.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="card">
      <h2>Linhas</h2>
      <input placeholder="Buscar linha ou nome..." value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="muted">{status} {lines.length ? `${filtered.length}/${lines.length} linhas` : ""}</p>
      <div style={{ maxHeight: "60vh", overflow: "auto" }}>
        {filtered.slice(0, 200).map((l) => (
          <div key={l.nl} style={{ padding: ".4rem 0", borderBottom: "1px solid #eee" }}>
            <strong>{l.line}</strong> — {l.name} <span className="muted">(NL {l.nl})</span>
          </div>
        ))}
      </div>
    </div>
  );
}
