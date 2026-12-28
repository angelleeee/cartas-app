import { CURRENCY_SYMBOL, fechaCorta, montoCorto } from "../../../format";
import { LLEGADAS_LOTE } from "../constantes";
import { insertsDeLote, totalLote, divisorLote, lugarEnLote, aUsd, cartasVendibles, vendiblesSinLlegar, lotePendiente, loteActivo } from "../lotes";
import type { PurchaseRow, EstadoLlegadaLote } from "../tipos";

/** Tarjeta de un lote sin detalle: cuánto costó, cuántas cartas tiene y a cuánto sale cada una. */
export function LoteCard({
  lote,
  onCargar,
  onEditar,
  onEliminar,
  onVender,
  onEstado,
  marcando,
  onDesarmar,
  onOcultar,
}: {
  lote: PurchaseRow;
  onCargar: () => void;
  onEditar: () => void;
  onEliminar: () => void;
  onVender: () => void;
  onEstado: (status: EstadoLlegadaLote) => void;
  marcando: boolean;
  onDesarmar: (desarmar: boolean) => void;
  onOcultar: (ocultar: boolean) => void;
}) {
  const desarmado = !!lote.lotDisassembledAt;
  const oculto = !!lote.lotHiddenAt;
  // Se desarma con todas sus cartas cargadas: si no, quedarían lugares que ya
  // no se pueden completar.
  const sePuedeDesarmar = lote.lotQuantity != null && lugarEnLote(lote) === 0;
  const sym = CURRENCY_SYMBOL[lote.currency];
  const total = totalLote(lote);
  const cargadas = lote.items.length;
  const cantidad = lote.lotQuantity;
  const divisor = divisorLote(lote);
  const envioLote = lote.lotShipping?.expense;
  const pendiente = lotePendiente(lote);
  // Envío repartido sobre las cartas ya cargadas (desde Gastos -> Recalcular).
  const envioUsd = lote.items.reduce((a, i) => a + Number(i.envioUsd ?? 0), 0);
  // Cartas que todavía se pueden vender con el lote.
  const vendibles = cartasVendibles(lote);

  return (
    <div className={`bg-surface border rounded-lg p-4 ${pendiente ? "border-gold-soft" : "border-border"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium truncate">
            {lote.lotName || "Lote sin nombre"}
            {desarmado && <span className="ml-2 text-xs font-normal text-ink-muted">(desarmado)</span>}
            {oculto && <span className="ml-2 text-xs font-normal text-ink-muted">(oculto)</span>}
          </p>
          <p className="text-xs text-ink-muted">
            {lote.seller.name} · {fechaCorta(lote.date)}
          </p>
          {lote.lotSet && (
            <p className="text-xs text-gold-dark truncate" title="Lote completo de esta colección">
              {[lote.lotSet, insertsDeLote(lote), lote.lotParallel].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {/* Los terminados ya no están a la vista: no hace falta ocultarlos. */}
          {(oculto || loteActivo(lote)) && (
            <button
              onClick={() => onOcultar(!oculto)}
              className="text-xs border border-border rounded-md px-2 py-1 text-ink-muted hover:text-ink hover:border-ink/40"
              title={
                oculto
                  ? "Volver a mostrarlo en Compras"
                  : "Sacarlo de esta lista. Sigue siendo un lote y no cambia nada en Inventario"
              }
            >
              {oculto ? "Mostrar" : "Ocultar"}
            </button>
          )}
          <button onClick={onEditar} className="text-ink-muted hover:text-ink text-sm" title="Editar lote">
            ✎
          </button>
          <button onClick={onEliminar} className="text-ink-muted hover:text-negative text-sm" title="Eliminar lote">
            ✕
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-3 text-sm">
        <div>
          <span className="block text-xs text-ink-muted">Precio del lote</span>
          {sym} {montoCorto(total)}
          <span className="block text-xs text-ink-muted">≈ US$ {montoCorto(aUsd(lote, total))}</span>
        </div>
        <div>
          <span className="block text-xs text-ink-muted">Cartas</span>
          {cargadas}
          {cantidad ? ` de ${cantidad}` : ""}
          {lote.lotMissingQty > 0 && (
            <span className="block text-xs text-negative">{lote.lotMissingQty} no llegaron</span>
          )}
        </div>
        <div>
          <span className="block text-xs text-ink-muted">Por carta (sin envío)</span>
          {divisor > 0 ? `US$ ${montoCorto(aUsd(lote, total) / divisor)}` : "—"}
          <span className="block text-xs text-ink-muted">
            {envioLote
              ? `+ envío del ${fechaCorta(envioLote.date)}${envioUsd > 0 ? ` (US$ ${montoCorto(envioUsd)} asignado)` : ""}`
              : envioUsd > 0
                ? `+ envío repartido US$ ${montoCorto(envioUsd)}`
                : "envío: sin asignar (Gastos → Recalcular)"}
          </span>
        </div>
      </div>

      {cargadas > 0 && (
        <p className="mt-2 text-xs text-ink-muted truncate" title={lote.items.map((i) => i.product.player || i.product.name).join(", ")}>
          {lote.items.map((i) => i.product.player || i.product.name).join(", ")}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          onClick={onCargar}
          disabled={lugarEnLote(lote) === 0}
          className="bg-ink text-white rounded-md px-3 py-1.5 text-xs font-medium hover:bg-ink-soft disabled:opacity-40"
          title={lugarEnLote(lote) === 0 ? "El lote no tiene espacios: todas sus cartas están cargadas o no llegaron" : undefined}
        >
          + Cargar cartas
        </button>
        <button
          onClick={() => onDesarmar(!desarmado)}
          disabled={!desarmado && !sePuedeDesarmar}
          className="border border-border rounded-md px-3 py-1.5 text-xs hover:border-ink/40 disabled:opacity-40"
          title={
            desarmado
              ? "Volver a manejarlo como lote"
              : sePuedeDesarmar
                ? "Las cartas pasan a venderse sueltas y el lote deja de aparecer acá"
                : "Primero cargá todas sus cartas (o marcá las que no llegaron)"
          }
        >
          {desarmado ? "Volver a armar" : "Desarmar lote"}
        </button>
        <button
          onClick={onVender}
          disabled={desarmado || vendibles.length === 0}
          className="border border-border rounded-md px-3 py-1.5 text-xs hover:border-ink/40 disabled:opacity-40"
          title={
            vendibles.length === 0
              ? "El lote no tiene cartas libres: cargá sus cartas o ya se vendieron todas"
              : vendiblesSinLlegar(lote) > 0
                ? "Todavía no llegó: reservar todo el lote para un comprador"
                : "Vender todo el lote junto, a un solo comprador"
          }
        >
          {vendiblesSinLlegar(lote) > 0 ? "Reservar" : "Vender"} lote{vendibles.length > 0 ? ` (${vendibles.length})` : ""}
        </button>
        <div className="flex sm:ml-auto" title="Llegada del lote entero (las cartas ya vendidas no se tocan)">
          {LLEGADAS_LOTE.map((l, i) => (
            <button
              key={l.value}
              type="button"
              disabled={marcando}
              onClick={() => onEstado(l.value)}
              className={`text-xs px-2.5 py-1 border whitespace-nowrap transition-colors disabled:opacity-50 ${
                i === 0 ? "rounded-l-md" : "-ml-px"
              } ${i === LLEGADAS_LOTE.length - 1 ? "rounded-r-md" : ""} ${
                lote.status === l.value ? `${l.activo} font-medium` : "bg-surface text-ink-muted border-border hover:text-ink"
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
