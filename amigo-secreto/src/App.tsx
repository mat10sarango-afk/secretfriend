import { Link, Route, Routes } from "react-router-dom";
import { configured } from "./api";
import Fx from "./fx";
import { UiProvider } from "./ui";
import Home from "./pages/Home";
import Crear from "./pages/Crear";
import Sala from "./pages/Sala";
import Admin from "./pages/Admin";

export default function App() {
  return (
    <UiProvider>
      <Fx />
      <main>
        {!configured && <div className="aviso-config">Falta conectar Supabase: copia <code>.env.example</code> a <code>.env</code> y completa las dos variables.</div>}
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/crear" element={<Crear />} />
          <Route path="/sala/:code" element={<Sala />} />
          <Route path="/sala/:code/admin" element={<Admin />} />
          <Route path="*" element={<div className="panel centro"><h2>Esta página no existe</h2><p className="sub">Revisa el enlace que te compartieron.</p><Link className="btn vino" to="/">Ir al inicio</Link></div>} />
        </Routes>
      </main>
    </UiProvider>
  );
}
