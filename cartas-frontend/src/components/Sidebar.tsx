import { NavLink } from "react-router-dom";

const NAV = [
  { to: "/", label: "Dashboard", end: true },
  { to: "/estadisticas", label: "Estadísticas" },
  { to: "/inventario", label: "Inventario" },
  { to: "/compras", label: "Compras" },
  { to: "/envios", label: "Envíos" },
  { to: "/ventas", label: "Ventas" },
  { to: "/gastos", label: "Gastos" },
  { to: "/vendedores", label: "Vendedores" },
  { to: "/clientes", label: "Clientes" },
];

export function Sidebar() {
  return (
    <aside className="w-60 shrink-0 bg-ink text-white flex flex-col h-screen sticky top-0">
      <div className="px-5 py-5 border-b border-white/10">
        <p className="text-[15px] font-semibold tracking-tight">Card Hobby ERP</p>
        <p className="text-xs text-white/40 mt-0.5">Gestión de inventario</p>
      </div>
      <nav className="flex-1 px-2 py-3 space-y-0.5">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `block px-3 py-2 rounded-md text-sm transition-colors ${
                isActive ? "bg-white/10 text-gold font-medium" : "text-white/70 hover:bg-white/5 hover:text-white"
              }`
            }
          >
            {item.label}
          </NavLink>
        ))}
      </nav>
      <div className="px-5 py-4 border-t border-white/10 text-[11px] text-white/30">
        v1.0 · local
      </div>
    </aside>
  );
}
