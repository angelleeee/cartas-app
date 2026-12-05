/**
 * Aspecto de los campos de filtro. Con un valor puesto se marcan en dorado,
 * así se ve de un vistazo qué está filtrando la tabla.
 */
export const claseFiltro = (activo: boolean) =>
  `w-full h-10 min-w-0 border rounded-md px-3 text-sm focus:outline-none focus:ring-2 focus:ring-gold/40 ${
    activo ? "border-gold !bg-gold-soft/40 font-medium" : "border-border bg-surface"
  }`;
