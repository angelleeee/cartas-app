import { BrowserRouter, Routes, Route } from "react-router-dom";
import { Sidebar } from "./components/Sidebar";
import { Dashboard } from "./pages/Dashboard";
import { Estadisticas } from "./pages/Estadisticas";
import { Inventario } from "./pages/Inventario";
import { Compras } from "./pages/Compras";
import { Envios } from "./pages/Envios";
import { Ventas } from "./pages/Ventas";
import { Gastos } from "./pages/Gastos";
import { Vendedores } from "./pages/Vendedores";
import { Clientes } from "./pages/Clientes";

export default function App() {
  return (
    <BrowserRouter>
      <div className="flex min-h-screen">
        <Sidebar />
        <main className="flex-1 p-8 max-w-6xl">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/estadisticas" element={<Estadisticas />} />
            <Route path="/inventario" element={<Inventario />} />
            <Route path="/compras" element={<Compras />} />
            <Route path="/envios" element={<Envios />} />
            <Route path="/ventas" element={<Ventas />} />
            <Route path="/gastos" element={<Gastos />} />
            <Route path="/vendedores" element={<Vendedores />} />
            <Route path="/clientes" element={<Clientes />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
