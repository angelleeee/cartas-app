import type { Antiguedad as Datos } from "../../../api/types";
import { fechaCorta, numero } from "../../../format";

const haceDias = (n: number) => (n === 0 ? "hoy" : n === 1 ? "hace 1 día" : `hace ${numero(n)} días`);

/**
 * Hace cuánto está sin vender: desde que llegó a Argentina o, si no quedó
 * registrado, desde la compra (y se aclara). Un lote muestra su carta más vieja.
 */
export function Antiguedad({ datos, deLote = false }: { datos: Datos | null | undefined; deLote?: boolean }) {
  if (!datos) return null; // vendida
  const cls = "block text-xs mt-1 whitespace-nowrap";
  if (datos.dias == null || !datos.fecha) {
    return <span className={`${cls} text-ink-muted`}>{datos.situacion === "NO_LLEGO" ? "no llegó" : "en camino"}</span>;
  }
  // La de la compra es una fecha elegida (medianoche UTC); las otras, el momento en que se anotó.
  const fecha = datos.desde === "COMPRA" ? fechaCorta(datos.fecha) : new Date(datos.fecha).toLocaleDateString("es-AR");
  const origen = { LLEGADA: "Llegó el", COMPRA: "Sin fecha de llegada registrada: se cuenta desde la compra, el", CARGA: "Sin compra: se cuenta desde que se cargó, el" };
  return (
    <span
      className={`${cls} ${datos.dias > 90 ? "text-gold-dark font-medium" : "text-ink-muted"}`}
      title={`${deLote ? "La carta más vieja del lote. " : ""}${origen[datos.desde ?? "LLEGADA"]} ${fecha}`}
    >
      {haceDias(datos.dias)}
      {datos.desde !== "LLEGADA" && (
        <span className="block font-normal text-[11px] text-ink-muted">
          {datos.desde === "COMPRA" ? "desde la compra" : "desde que se cargó"}
        </span>
      )}
    </span>
  );
}
