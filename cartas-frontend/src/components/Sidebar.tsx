import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";

const NAV = [
  { to: "/", label: "Dashboard", end: true },
  { to: "/estadisticas", label: "Estadísticas" },
  { to: "/inventario", label: "Inventario" },
  { to: "/compras", label: "Compras" },
  { to: "/ventas", label: "Ventas" },
  { to: "/gastos", label: "Gastos" },
  { to: "/vendedores", label: "Vendedores" },
  { to: "/clientes", label: "Clientes" },
];

export function Sidebar() {
  const [open, setOpen] = useState(false);
  const location = useLocation();

  // Cierra el menú móvil al navegar
  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <>
      {/* Barra superior (solo móvil) */}
      <header className="md:hidden sticky top-0 z-40 bg-ink text-white flex items-center justify-between px-4 h-14">
        <p className="text-[15px] font-semibold tracking-tight">Card Hobby ERP</p>
        <button
          onClick={() => setOpen((o) => !o)}
          className="p-2 -mr-2 rounded-md hover:bg-white/10"
          aria-label={open ? "Cerrar menú" : "Abrir menú"}
          aria-expanded={open}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </header>

      {open && <div className="md:hidden fixed inset-0 top-14 bg-black/40 z-30" onClick={() => setOpen(false)} />}

      <aside
        className={`bg-ink text-white flex flex-col z-30 w-64 fixed top-14 bottom-0 left-0 transition-transform md:translate-x-0 md:w-60 md:shrink-0 md:sticky md:top-0 md:bottom-auto md:h-screen ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="hidden md:block px-5 py-5 border-b border-white/10">
          <p className="text-[15px] font-semibold tracking-tight">Card Hobby ERP</p>
          <p className="text-xs text-white/40 mt-0.5">Gestión de inventario</p>
        </div>
        <nav className="flex-1 px-2 py-3 space-y-0.5 overflow-y-auto">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `block px-3 py-2.5 md:py-2 rounded-md text-sm transition-colors ${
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
    </>
  );
}
