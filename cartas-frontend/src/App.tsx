import { BrowserRouter, Routes, Route } from "react-router-dom";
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
