import { memo, type RefObject } from "react";
import type { PurchaseItemStatus } from "../../../api/types";
import { BotonDetalles } from "../../../components/BotonDetalles";
import { NombreVendedor } from "../../../components/NombreVendedor";
import { Paginacion } from "../../../components/Paginacion";
import { CURRENCY_SYMBOL, fechaCorta, montoCorto } from "../../../format";
import { STATUS_LABELS, inputCls, STATUS_MANUALES } from "../constantes";
import { lotePendiente, loteActivo } from "../lotes";
import type { PurchaseRow, PaginaCompras, AccionesListado } from "../tipos";
import { Chip } from "./Chip";
import { LoteCard } from "./LoteCard";

/**
 * Lo que está debajo del formulario: los lotes, los filtros y la tabla del mes.
 * Va aparte y memorizado para que tipear en el formulario no lo redibuje.
 */
export const ListadoCompras = memo(function ListadoCompras({
  lotes,
  pagina,
  page,
  pageSize,
  setPage,
  setPageSize,
  verLotesCompletos,
  setVerLotesCompletos,
  monthFilter,
  setMonthFilter,
  statusFilter,
  setStatusFilter,
  marcandoLote,
  acciones,
}: {
  lotes: PurchaseRow[];
  pagina: PaginaCompras | null;
  // Valores sueltos (no el objeto de usePaginacion, que es nuevo en cada
  // dibujo): así tipear en el formulario no redibuja el listado.
  page: number;
  pageSize: number;
  setPage: (n: number) => void;
  setPageSize: (n: number) => void;
  verLotesCompletos: boolean;
  setVerLotesCompletos: (v: boolean) => void;
  monthFilter: string;
  setMonthFilter: (v: string) => void;
  statusFilter: PurchaseItemStatus | "TODOS";
  setStatusFilter: (v: PurchaseItemStatus | "TODOS") => void;
  marcandoLote: string | null;
  acciones: RefObject<AccionesListado>;
}) {
  const lotesVisibles = verLotesCompletos ? lotes : lotes.filter(loteActivo);

  // La página del mes viene armada del servidor (filtrada por estado). Los
  // conteos de cada estado y el total del mes se calculan allá sobre TODO el
  // mes, no solo sobre la página que se ve.
  const rows = pagina?.items ?? [];
  const statusCounts = pagina?.resumen.counts ?? {};
  const totalMesCny = pagina?.resumen.totalMesCny ?? 0;
  const totalMesUsd = pagina?.resumen.totalMesUsd ?? 0;

  return (
    <>
    {/* ---------- Lotes sin detalle ---------- */}
    {lotes.length > 0 && (
      <section className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h2 className="font-medium">
            Lotes
            <span className="text-sm text-ink-muted font-normal"> · {lotes.filter((l) => lotePendiente(l) && !l.lotHiddenAt).length} por cargar</span>
          </h2>
          <label
            className="flex items-center gap-1.5 text-xs text-ink-muted"
            title="Los lotes que ocultaste, los desarmados y los que ya no tienen cartas por cargar ni por vender"
          >
            <input type="checkbox" checked={verLotesCompletos} onChange={(e) => setVerLotesCompletos(e.target.checked)} />
            Mostrar también los terminados y ocultos
          </label>
        </div>
        {lotesVisibles.length === 0 ? (
          <p className="text-sm text-ink-muted">No hay lotes a la vista con cartas por cargar ni por vender.</p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-3">
            {lotesVisibles.map((p) => (
              <LoteCard
                key={p.id}
                lote={p}
                onCargar={() => acciones.current.setCargarLote(p)}
                onEditar={() => acciones.current.setEditarLote(p)}
                onEliminar={() => acciones.current.eliminar(p.id, true)}
                onVender={() => acciones.current.setVenderLote(p)}
                onEstado={(status) => acciones.current.marcarLlegadaLote(p, status)}
                marcando={marcandoLote === p.id}
                onDesarmar={(desarmar) => acciones.current.desarmarLote(p, desarmar)}
                onOcultar={(ocultar) => acciones.current.ocultarLote(p, ocultar)}
              />
            ))}
          </div>
        )}
      </section>
    )}

    {/* ---------- Filtros ---------- */}
    <div className="flex flex-wrap items-center gap-3 mb-3">
      <input
        type="month"
        value={monthFilter}
        onChange={(e) => setMonthFilter(e.target.value)}
        className={inputCls}
      />
      <div className="flex flex-wrap gap-1.5">
        <Chip active={statusFilter === "TODOS"} onClick={() => setStatusFilter("TODOS")}>
          Todas
        </Chip>
        {[...STATUS_MANUALES, "VENDIDO" as PurchaseItemStatus].map((s) => (
          <Chip key={s} active={statusFilter === s} onClick={() => setStatusFilter(s)}>
            {STATUS_LABELS[s]} · {statusCounts[s] ?? 0}
          </Chip>
        ))}
      </div>
      <div className="w-full sm:w-auto sm:ml-auto flex items-center gap-4 text-sm text-ink-muted">
        <span>
          Mes (c/envío): <b className="text-ink">¥ {montoCorto(totalMesCny)}</b> ·{" "}
          <b className="text-ink">US$ {montoCorto(totalMesUsd)}</b>
        </span>
      </div>
    </div>

    {/* ---------- Tabla ---------- */}
    <Paginacion
      page={page}
      pageSize={pageSize}
      total={pagina?.total ?? 0}
      onPage={setPage}
      onPageSize={setPageSize}
    />
    <div className="bg-surface border border-border rounded-lg overflow-x-auto">
      <table className="tabla-tarjetas w-full text-sm">
        <thead className="bg-paper border-b border-border text-left text-ink-muted">
          <tr>
            <th className="px-3 py-2.5 font-medium">Fecha</th>
            <th className="px-3 py-2.5 font-medium">Vendedor</th>
            <th className="px-3 py-2.5 font-medium">Deporte</th>
            <th className="px-3 py-2.5 font-medium">Carta</th>
            <th className="px-3 py-2.5 font-medium">Costo c/envío</th>
            <th className="px-3 py-2.5 font-medium">USD c/envío</th>
            <th className="px-3 py-2.5 font-medium text-right"></th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={7} className="px-3 py-6 text-center text-ink-muted">
                No hay cartas cargadas para este mes/estado.
              </td>
            </tr>
          )}
          {rows.map((item) => {
            const p = item.purchase;
            const cardName = item.product.player || item.product.name;
            // Costo de la carta = lo pagado al vendedor + la parte del envío
            // que se le repartió desde Gastos.
            const compraOriginal = item.unitPriceOriginal * item.quantity;
            const compraUsd = Number(item.unitPriceUsd) * item.quantity;
            const envioUsd = Number(item.envioUsd ?? 0);
            const tasa = Number(p.exchangeRate) || 1; // USD por 1 unidad de la moneda
            const envioOriginal = envioUsd / tasa;
            return (
              <tr key={item.id} className="border-b border-border last:border-0">
                <td data-label="Fecha" className="px-3 py-2.5 whitespace-nowrap">{fechaCorta(p.date)}</td>
                <td data-label="Vendedor" className="px-3 py-2.5">
                  <NombreVendedor seller={p.seller} />
                  {p.shipment && <div className="text-xs text-ink-muted">🚢 {p.shipment.name}</div>}
                </td>
                <td data-label="Deporte" className="px-3 py-2.5">
                  {item.product.type === "ACCESORIO" ? (
                    <span className="text-xs text-ink-muted">Accesorio</span>
                  ) : (
                    item.product.sport ?? "—"
                  )}
                </td>
                <td className="tt-titulo px-3 py-2.5">
                  <div>
                    {cardName}
                    {item.quantity > 1 && <span className="text-ink-muted"> · x{item.quantity}</span>}
                  </div>
                  <div className="text-xs text-ink-muted">
                    {item.product.type === "ACCESORIO"
                      ? item.product.description || "—"
                      : [
                          item.product.set,
                          item.product.cardNumber && `#${item.product.cardNumber}`,
                          item.product.language,
                          item.product.insertName,
                          item.product.parallel,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                  </div>
                  {item.product.type === "CARTA" && (
                    <div className="mt-1">
                      <BotonDetalles
                        productId={item.product.id}
                        value={!!item.product.hasDetails}
                        onChange={(hasDetails) => acciones.current.marcarDetalles(item.product.id, hasDetails)}
                        onError={(msg) => acciones.current.setError(msg)}
                      />
                    </div>
                  )}
                  {p.isLot && !p.lotDisassembledAt && (
                    <button
                      onClick={() => acciones.current.editarLoteDe(p.id)}
                      className="mt-0.5 text-[11px] text-gold-dark hover:underline"
                      title="Ver o corregir el lote"
                    >
                      Lote{p.lotName ? ` «${p.lotName}»` : ""} · {p.itemsCount} carta(s)
                    </button>
                  )}
                </td>
                <td data-label="Costo c/envío" className="px-3 py-2.5 whitespace-nowrap">
                  {CURRENCY_SYMBOL[p.currency]} {montoCorto(compraOriginal + envioOriginal)}
                  {envioUsd > 0 && (
                    <div className="text-xs text-ink-muted">
                      {montoCorto(compraOriginal)} + {montoCorto(envioOriginal)} envío
                    </div>
                  )}
                </td>
                <td data-label="USD c/envío" className="px-3 py-2.5 whitespace-nowrap">
                  US$ {montoCorto(compraUsd + envioUsd)}
                  {envioUsd > 0 && (
                    <div className="text-xs text-ink-muted">
                      {montoCorto(compraUsd)} + {montoCorto(envioUsd)} envío
                    </div>
                  )}
                </td>
                <td className="tt-acciones px-3 py-2.5 text-right whitespace-nowrap">
                  <button
                    onClick={() => acciones.current.setEditarItem({ p, item })}
                    className="text-ink-muted hover:text-ink mr-3"
                    title={item.product.type === "ACCESORIO" ? "Editar producto" : "Editar carta"}
                  >
                    ✎
                  </button>
                  <button
                    onClick={() => acciones.current.quitarItem(p, item)}
                    className="text-ink-muted hover:text-negative"
                    title={p.isLot ? "Quitar esta carta del lote" : "Quitar esta carta"}
                  >
                    ✕
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    <Paginacion
      page={page}
      pageSize={pageSize}
      total={pagina?.total ?? 0}
      onPage={setPage}
      onPageSize={setPageSize}
      abajo
    />
    </>
  );
});
