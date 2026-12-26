import type { ProductStatus } from "../../../api/types";
import { fechaCorta, montoCorto } from "../../../format";
import { Link } from "react-router-dom";
import { STATUS_LABEL } from "../constantes";
import type { FilaLote } from "../tipos";
import { claseVender } from "../unidades";
import { Antiguedad } from "./Antiguedad";
import { CeldaPrecio, CeldaEnvio } from "./Celdas";

/**
 * Un lote en una sola fila: su título, cuántas cartas tiene (y cuántas
 * coinciden si hay filtros), en qué estado están y lo que costaron. La flecha
 * despliega sus cartas debajo, que se venden como cualquier otra.
 */
export function FilaDeLote({
  lote,
  abierto,
  hayFiltros,
  onAlternar,
  onVender,
  onPrecio,
  tasa,
}: {
  lote: FilaLote;
  abierto: boolean;
  hayFiltros: boolean;
  onAlternar: () => void;
  onVender: () => void;
  onPrecio: () => void;
  tasa: number | null;
}) {
  const estados = Object.entries(lote.estados) as [ProductStatus, number][];
  const reservadas = lote.estados.RESERVADO ?? 0;
  const vendidas = lote.vendidas;
  const sinCartas = lote.cartasDelLote === 0;
  const filtradas = hayFiltros && lote.cartas + lote.ocultas < lote.cartasDelLote;
  return (
    <tr className={`border-b border-border ${abierto ? "bg-gold-soft/15" : "hover:bg-paper/60"}`}>
      <td className={`pl-4 py-2.5 ${sinCartas ? "tt-vacia" : "tt-check"}`}>
        {!sinCartas && (
          <button
            onClick={onAlternar}
            className="text-ink-muted hover:text-ink w-5"
            aria-expanded={abierto}
            title={abierto ? "Ocultar las cartas del lote" : "Ver las cartas del lote"}
          >
            {abierto ? "▾" : "▸"}
          </button>
        )}
      </td>
      <td className="tt-titulo px-4 py-2.5" colSpan={2}>
        {sinCartas ? (
          <span className="font-medium">📦 Lote «{lote.lotName}»</span>
        ) : (
          <button
            onClick={onAlternar}
            className="text-left font-medium hover:underline underline-offset-2"
            title={abierto ? "Ocultar las cartas del lote" : "Ver las cartas del lote"}
          >
            📦 Lote «{lote.lotName}»
          </button>
        )}
        <div className="text-xs text-ink-muted mt-0.5">
          {[lote.seller?.name, fechaCorta(lote.date), filtradas && `${lote.cartas} de ${lote.cartasDelLote} coinciden con la búsqueda`]
            .filter(Boolean)
            .join(" · ")}
        </div>
      </td>
      <td className="tt-vacia px-4 py-2.5">
        <span className="text-xs text-ink-muted">—</span>
      </td>
      <td data-label="Cantidad" className="px-4 py-2.5 whitespace-nowrap">
        {sinCartas ? (
          <div>{lote.compradas != null ? `${lote.compradas} cartas` : "—"}</div>
        ) : (
          <>
            <div>
              <b>{lote.disponibles}</b> <span className="text-ink-muted">de {lote.cartas}</span>
            </div>
            <div className="text-xs text-ink-muted">disponible{lote.disponibles === 1 ? "" : "s"}</div>
          </>
        )}
        {(sinCartas || (lote.porCargar ?? 0) > 0) && (
          <Link to="/compras" className="text-xs text-gold-dark hover:underline" title="Las cartas del lote se cargan en Compras">
            {sinCartas ? "sin cargar →" : `faltan cargar ${lote.porCargar} →`}
          </Link>
        )}
      </td>
      <td data-label="Estado" className="px-4 py-2.5">
        <div className="flex flex-col items-start gap-1">
          {estados.map(([estado, n]) => (
            <span
              key={estado}
              className="text-xs whitespace-nowrap inline-block bg-gold-soft text-gold-dark px-2 py-1 rounded"
            >
              {STATUS_LABEL[estado]}
              {estados.length > 1 && ` · ${n}`}
            </span>
          ))}
          <Antiguedad datos={lote.antiguedad} deLote />
        </div>
      </td>
      <td data-label="Costo" className="px-4 py-2.5 whitespace-nowrap">
        US$ {montoCorto(lote.costoUsd)}
        {lote.cartas > 0 && (
          <span className="block text-xs text-ink-muted">US$ {montoCorto(lote.costoUsd / lote.cartas)} c/u</span>
        )}
        {sinCartas && !!lote.compradas && (
          <span className="block text-xs text-ink-muted" title="Sin el envío: se reparte al cargar las cartas">
            US$ {montoCorto(lote.costoUsd / lote.compradas)} c/u
          </span>
        )}
      </td>
      <td data-label="Precio" className={`px-4 py-2.5 whitespace-nowrap ${lote.libres > 0 ? "" : "tt-vacia"}`}>
        {lote.libres > 0 ? (
          <CeldaPrecio
            precio={lote.precio}
            tasa={tasa}
            onAnotar={onPrecio}
            etiqueta="Precio del lote"
            porCarta={lote.libres}
          />
        ) : (
          <span className="text-xs text-ink-muted">—</span>
        )}
      </td>
      <td
        className={`px-4 py-2.5 text-xs whitespace-nowrap ${lote.libres + reservadas + vendidas > 0 ? "tt-acciones" : "tt-vacia"}`}
      >
        <div className="flex flex-col items-start gap-1">
          {lote.libres > 0 && (
            <button
              onClick={onVender}
              className={claseVender(lote.libresSinLlegar > 0)}
              title={
                lote.libresSinLlegar > 0
                  ? `Todavía no llegó: reservar juntas las ${lote.libres} cartas libres del lote para un mismo comprador`
                  : `Vender juntas las ${lote.libres} cartas libres del lote a un mismo comprador`
              }
            >
              {lote.libresSinLlegar > 0 ? "Reservar lote" : "Vender lote"}
            </button>
          )}
          {reservadas > 0 && <span className="text-gold-dark">⏳ {reservadas} reservada(s)</span>}
          {vendidas > 0 && <span className="text-positive">✓ {vendidas} vendida(s)</span>}
          {lote.libres === 0 && reservadas === 0 && vendidas === 0 && <span className="text-ink-muted">—</span>}
        </div>
      </td>
      <td data-label="Envío" className={`px-4 py-2.5 whitespace-nowrap ${lote.envio || lote.barco ? "" : "tt-vacia"}`}>
        <CeldaEnvio envio={lote.envio} barco={lote.barco} />
      </td>
    </tr>
  );
}
