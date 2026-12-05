import type { ReactNode } from "react";

/** Un filtro con su nombre arriba (y, si hace falta, un link al lado del nombre). */
export function Filtro({ nombre, accion, children }: { nombre: string; accion?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 mb-1 text-xs">
        <span className="font-medium text-ink-muted truncate">{nombre}</span>
        {accion}
      </div>
      <label className="block">
        <span className="sr-only">{nombre}</span>
        {children}
      </label>
    </div>
  );
}
