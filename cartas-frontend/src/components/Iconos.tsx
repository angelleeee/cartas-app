/** Íconos de línea (24x24) para el menú y el Dashboard, sin dependencias. */
const TRAZOS = {
  dashboard: "M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z",
  estadisticas: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  inventario: "M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10",
  compras: "M3 4h2l2.4 11h10.2L20 7H6M9 20h.01M17 20h.01",
  ventas: "M3 12V4h8l10 10-8 8L3 12zM7.5 8h.01",
  gastos: "M6 3h12v18l-3-2-3 2-3-2-3 2V3zM9 8h6M9 12h6",
  yuanes: "M6 4l6 8 6-8M12 12v8M8 13h8M8 17h8",
  envios: "M3 17c1.5 1.5 3 1.5 4.5 0 1.500 1.500 3 1.500 4.500 0 1.500 1.500 3 1.500 4.500 0 1.500 1.500 3 1.500 4.500 0M5 14l-1-4h16l-1 4M8 10V6h8v4M12 6V3",
  vendedores: "M4 10v10h16V10M3 10l2-6h14l2 6H3zM10 20v-5h4v5",
  clientes: "M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 3.5a4 4 0 010 7.500M18 15.500c2.500.7 4 2.500 4 5.500",
  reloj: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2",
  subida: "M3 17l6-6 4 4 8-8M15 7h6v6",
} as const;

export type NombreIcono = keyof typeof TRAZOS;

export function Icono({ nombre, className = "w-[18px] h-[18px]" }: { nombre: NombreIcono; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden
    >
      <path d={TRAZOS[nombre]} />
    </svg>
  );
}
