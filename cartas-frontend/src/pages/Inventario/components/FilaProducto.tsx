import { memo, type RefObject } from "react";
import type { Product } from "../../../api/types";
import { BotonDetalles } from "../../../components/BotonDetalles";
import { STATUS_LABEL } from "../constantes";
import type { AccionesFila } from "../tipos";
import { ventaDe, unidadesDe, esConStock, sePuedeVender, seReserva, precioDe } from "../unidades";
import { CeldaCosto, CeldaPrecio, CeldaEnvio } from "./Celdas";
import { Antiguedad } from "./Antiguedad";
import { SaleCell } from "./SaleCell";
import { VentasConStock } from "./VentasConStock";

export const FilaProducto = memo(function FilaProducto({
  p,
  elegida,
  buscadores,
  acciones,
  tasa,
  enLote = false,
}: {
  p: Product;
  elegida: boolean;
  buscadores: string[] | undefined;
  acciones: RefObject<AccionesFila>;
  tasa: number | null;
  // Es una carta de un lote desplegado: va con sangría debajo del lote.
  enLote?: boolean;
}) {
  const venta = ventaDe(p);
  const cardName = p.player || p.name;
  const stock = esConStock(p) ? unidadesDe(p) : null;
  return (
    <tr
      className={`border-b border-border last:border-0 ${
        elegida ? "bg-gold-soft/30" : enLote ? "bg-paper/40 hover:bg-paper/70" : "hover:bg-paper/60"
      }`}
    >
      <td className={`pl-4 py-2.5 ${sePuedeVender(p) ? "tt-check" : "tt-vacia"}`}>
        {sePuedeVender(p) && (
          <input
            type="checkbox"
            checked={elegida}
            onChange={() => acciones.current.alternarSeleccion(p)}
            aria-label={`Elegir ${cardName}`}
          />
        )}
      </td>
      <td className={`tt-titulo px-4 py-2.5 ${enLote ? "pl-9" : ""}`}>
        {p.name}
        <button
          onClick={() => acciones.current.editar(p.id)}
          className="ml-1.5 text-ink-muted hover:text-ink"
          title={p.type === "CARTA" ? "Editar carta" : "Editar producto"}
          aria-label={`Editar ${cardName}`}
        >
          ✎
        </button>
      </td>
      <td className="px-4 py-2.5 text-ink-muted">
        {p.type === "ACCESORIO"
          ? p.description || "Accesorio"
          : [
              // El jugador ya está en la columna «Jugador» (es el nombre de la carta): solo
              // se repite acá si es distinto.
              p.player && p.player.trim().toLowerCase() !== p.name.trim().toLowerCase() ? p.player : null,
              p.set,
              p.cardNumber && `#${p.cardNumber}`,
              p.language,
              p.insertName,
              p.parallel,
            ]
              .filter(Boolean)
              .join(" · ") || "—"}
        {buscadores && (
          <span
            className="ml-2 text-xs bg-gold-soft text-gold-dark px-1.5 py-0.5 rounded whitespace-nowrap"
            title="Está en la lista de deseos: ofrecésela desde Clientes"
          >
            🔔 la busca {buscadores.join(", ")}
          </span>
        )}
      </td>
      <td data-label="Detalles" className={`px-4 py-2.5 whitespace-nowrap ${p.type === "CARTA" ? "" : "tt-vacia"}`}>
        {p.type === "CARTA" ? (
          <BotonDetalles
            productId={p.id}
            value={!!p.hasDetails}
            onChange={(hasDetails) => acciones.current.marcarDetalles(p.id, hasDetails)}
            onError={(msg) => acciones.current.setError(msg)}
          />
        ) : (
          <span className="text-xs text-ink-muted">—</span>
        )}
      </td>
      <td data-label="Cantidad" className={`px-4 py-2.5 whitespace-nowrap ${stock ? "" : "tt-vacia"}`}>
        {stock ? (
          <>
            <div>
              <b>{stock.disponibles}</b> <span className="text-ink-muted">de {stock.total}</span>
            </div>
            <div className="text-xs text-ink-muted">
              disponible{stock.disponibles === 1 ? "" : "s"}
              {stock.reservadas > 0 && <> · {stock.reservadas} reservada{stock.reservadas === 1 ? "" : "s"}</>}
              {stock.vendidas > 0 && <> · {stock.vendidas} vendida{stock.vendidas === 1 ? "" : "s"}</>}
            </div>
          </>
        ) : (
          <span className="text-ink-muted">1</span>
        )}
      </td>
      <td data-label="Estado" className="px-4 py-2.5 whitespace-nowrap">
        <span className="text-xs whitespace-nowrap inline-block bg-gold-soft text-gold-dark px-2 py-1 rounded">
          {STATUS_LABEL[p.status]}
        </span>
        <Antiguedad datos={p.antiguedad} />
      </td>
      <td data-label="Costo" className="px-4 py-2.5 whitespace-nowrap">
        {p.isGift ? <span className="text-xs text-ink-muted whitespace-nowrap">🎁 Regalo</span> : <CeldaCosto costo={p.costo} />}
      </td>
      <td data-label="Precio" className={`px-4 py-2.5 whitespace-nowrap ${p.status === "VENDIDO" ? "tt-vacia" : ""}`}>
        <CeldaPrecio
          precio={p.status === "VENDIDO" ? undefined : precioDe(p)}
          tasa={tasa}
          onAnotar={() => acciones.current.anotarPrecio(p)}
        />
      </td>
      <td className="tt-acciones px-4 py-2.5">
        {stock ? (
          <VentasConStock p={p} cardName={cardName} disponibles={stock.disponibles} acciones={acciones} />
        ) : (
          <SaleCell
            venta={venta}
            onSell={() => acciones.current.setSellFor({ productId: p.id, card: cardName, disponibles: 1, precio: precioDe(p), reservar: seReserva(p) })}
            reservar={seReserva(p)}
            onPay={() =>
              venta &&
              acciones.current.setPayFor({ saleId: venta.sale.id, buyer: venta.sale.buyerName ?? "", card: cardName })
            }
            onCancel={() => venta && acciones.current.cancelarVenta(venta.sale.id)}
          />
        )}
      </td>
      <td data-label="Envío" className={`px-4 py-2.5 whitespace-nowrap ${p.envio || p.barco ? "" : "tt-vacia"}`}>
        <CeldaEnvio envio={p.envio} barco={p.barco} />
      </td>
    </tr>
  );
});
