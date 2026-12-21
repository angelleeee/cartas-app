import { lazy, Suspense, useEffect, useState } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { haySesion, SESION_CERRADA } from "./api/client";
import { Login } from "./pages/Login";
import { Sidebar } from "./components/Sidebar";

// Cada página es un archivo aparte que se baja recién cuando se abre (el
// Login no: es lo primero que se ve). Las páginas exportan con nombre, y
// lazy() pide un export default.
const Dashboard = lazy(() => import("./pages/Dashboard").then((m) => ({ default: m.Dashboard })));
const Estadisticas = lazy(() => import("./pages/Estadisticas").then((m) => ({ default: m.Estadisticas })));
const Inventario = lazy(() => import("./pages/Inventario").then((m) => ({ default: m.Inventario })));
const Compras = lazy(() => import("./pages/Compras").then((m) => ({ default: m.Compras })));
const Ventas = lazy(() => import("./pages/Ventas").then((m) => ({ default: m.Ventas })));
const Gastos = lazy(() => import("./pages/Gastos").then((m) => ({ default: m.Gastos })));
const Yuanes = lazy(() => import("./pages/Yuanes").then((m) => ({ default: m.Yuanes })));
const EnviosMaritimos = lazy(() => import("./pages/EnviosMaritimos").then((m) => ({ default: m.EnviosMaritimos })));
const Vendedores = lazy(() => import("./pages/Vendedores").then((m) => ({ default: m.Vendedores })));
const Clientes = lazy(() => import("./pages/Clientes").then((m) => ({ default: m.Clientes })));

export default function App() {
  // Sin sesión se muestra solo la pantalla de entrada. Si la API rechaza el
  // token (venció), el cliente avisa con SESION_CERRADA y se vuelve acá.
  const [conSesion, setConSesion] = useState(haySesion);
  useEffect(() => {
    const salir = () => setConSesion(false);
    window.addEventListener(SESION_CERRADA, salir);
    return () => window.removeEventListener(SESION_CERRADA, salir);
  }, []);

  if (!conSesion) return <Login onEntrar={() => setConSesion(true)} />;

  return (
    <BrowserRouter>
      <div className="md:flex min-h-screen">
        <Sidebar />
        <main className="flex-1 min-w-0 p-4 md:p-8 max-w-[1800px]">
          <Suspense fallback={<p className="text-sm text-ink-muted">Cargando…</p>}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/estadisticas" element={<Estadisticas />} />
              <Route path="/inventario" element={<Inventario />} />
              <Route path="/compras" element={<Compras />} />
              <Route path="/ventas" element={<Ventas />} />
              <Route path="/gastos" element={<Gastos />} />
              <Route path="/yuanes" element={<Yuanes />} />
              <Route path="/envios" element={<EnviosMaritimos />} />
              <Route path="/vendedores" element={<Vendedores />} />
              <Route path="/clientes" element={<Clientes />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </BrowserRouter>
  );
}
