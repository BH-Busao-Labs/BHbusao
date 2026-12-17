import { Routes, Route, Link } from "react-router-dom";
import Home from "./pages/Home";
import Lines from "./pages/Lines";
import Stops from "./pages/Stops";
import MapPage from "./pages/MapPage";
import Trip from "./pages/Trip";
import Favorites from "./pages/Favorites";
import Settings from "./pages/Settings";
import LineDetail from "./pages/LineDetail";
import StopDetail from "./pages/StopDetail";

export default function App() {
  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand">BH Busão</Link>
        <nav>
          <Link to="/map">Mapa</Link>
          <Link to="/lines">Linhas</Link>
          <Link to="/stops">Paradas</Link>
          <Link to="/trip">Viagens</Link>
          <Link to="/favorites">Favoritos</Link>
          <Link to="/settings">Config</Link>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/map" element={<MapPage />} />
          <Route path="/lines" element={<Lines />} />
          <Route path="/lines/:id" element={<LineDetail />} />
          <Route path="/stops" element={<Stops />} />
          <Route path="/stops/:id" element={<StopDetail />} />
          <Route path="/trip" element={<Trip />} />
          <Route path="/favorites" element={<Favorites />} />
          <Route path="/settings" element={<Settings />} />
        </Routes>
      </main>
    </div>
  );
}
