import { useState } from "react";
import { NavLink } from "react-router-dom";
import { cerrarSesion } from "../api/client";
import { Icono, type NombreIcono } from "./Iconos";

type Item = { to: string; label: string; icono: NombreIcono; end?: boolean };

const NAV: { grupo: string; items: Item[] }[] = [
  {
    grupo: "Resumen",
    items: [
      { to: "/", label: "Dashboard", icono: "dashboard", end: true },
      { to: "/estadisticas", label: "Estadísticas", icono: "estadisticas" },
    ],
  },
  {
    grupo: "Mercadería",
    items: [
      { to: "/inventario", label: "Inventario", icono: "inventario" },
      { to: "/compras", label: "Compras", icono: "compras" },
      { to: "/envios", label: "Envíos marítimos", icono: "envios" },
      { to: "/vendedores", label: "Vendedores", icono: "vendedores" },
    ],
  },
  {
    grupo: "Plata",
    items: [
      { to: "/ventas", label: "Ventas", icono: "ventas" },
      { to: "/gastos", label: "Gastos", icono: "gastos" },
      { to: "/yuanes", label: "Yuanes", icono: "yuanes" },
      { to: "/clientes", label: "Clientes", icono: "clientes" },
    ],
  },
];

export function Sidebar() {
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* Barra superior (solo móvil) */}
      <header className="md:hidden sticky top-0 z-40 bg-ink text-white flex items-center justify-between px-4 h-14">
        <Marca />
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
        className={`bg-ink text-white flex flex-col z-30 w-64 fixed top-14 bottom-0 left-0 transition-transform md:translate-x-0 md:w-56 md:shrink-0 md:sticky md:top-0 md:bottom-auto md:h-screen ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="hidden md:block px-4 py-4 border-b border-white/10">
          <Marca />
        </div>
        <nav className="flex-1 px-2 py-2 overflow-y-auto">
          {NAV.map((g) => (
            <div key={g.grupo} className="mt-3 first:mt-1">
              <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-white/45">{g.grupo}</p>
              <div className="space-y-0.5">
                {g.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    // Cierra el menú móvil al navegar
                    onClick={() => setOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 px-3 py-2.5 md:py-2 rounded-md text-sm transition-colors ${
                        isActive ? "bg-white/10 text-white font-medium [&>svg]:text-gold" : "text-white/70 hover:bg-white/5 hover:text-white"
                      }`
                    }
                  >
                    <Icono nombre={item.icono} />
                    {item.label}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="px-2 py-3 border-t border-white/10">
          <button
            onClick={cerrarSesion}
            className="w-full text-left px-3 py-2.5 md:py-2 rounded-md text-sm text-white/70 hover:bg-white/5 hover:text-white"
          >
            Cerrar sesión
          </button>
        </div>
      </aside>
    </>
  );
}

function Marca() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="grid place-items-center w-8 h-8 rounded-md bg-gold text-white">
        <Icono nombre="inventario" />
      </span>
      <div>
        <p className="text-[15px] font-semibold tracking-tight leading-tight">Card Hobby ERP</p>
        <p className="text-[11px] text-white/50 leading-tight">Gestión de inventario</p>
      </div>
    </div>
  );
}
