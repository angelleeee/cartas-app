import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { haySesion, SESION_CERRADA } from "./api/client";
import { Login } from "./pages/Login";
import { Sidebar } from "./components/Sidebar";
import { Dashboard } from "./pages/Dashboard";
import { Estadisticas } from "./pages/Estadisticas";
import { Inventario } from "./pages/Inventario";
import { Compras } from "./pages/Compras";
import { Ventas } from "./pages/Ventas";
import { Gastos } from "./pages/Gastos";
import { EnviosMaritimos } from "./pages/EnviosMaritimos";
import { Vendedores } from "./pages/Vendedores";
import { Clientes } from "./pages/Clientes";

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
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/estadisticas" element={<Estadisticas />} />
            <Route path="/inventario" element={<Inventario />} />
            <Route path="/compras" element={<Compras />} />
            <Route path="/ventas" element={<Ventas />} />
            <Route path="/gastos" element={<Gastos />} />
            <Route path="/envios" element={<EnviosMaritimos />} />
            <Route path="/vendedores" element={<Vendedores />} />
            <Route path="/clientes" element={<Clientes />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
