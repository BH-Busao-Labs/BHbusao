import { useEffect, useState } from "react";
export default function Settings() {
  const [theme, setTheme] = useState(localStorage.getItem("theme") || "system");
  useEffect(() => { localStorage.setItem("theme", theme); document.documentElement.setAttribute("data-theme", theme === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : theme); }, [theme]);
  return (
    <div className="card">
      <h2>Configurações</h2>
      <label>Tema</label>
      <select value={theme} onChange={(e) => setTheme(e.target.value)}>
        <option value="system">Sistema</option>
        <option value="light">Claro</option>
        <option value="dark">Escuro</option>
      </select>
      <p className="muted">BH Busão v0.1.0 — Open Source MIT</p>
    </div>
  );
}
