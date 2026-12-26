import type { LineaAviso } from "../../aviso";
import { porcentaje } from "../../format";
import { juntarPorCarta } from "../../lineasVenta";
import type { SaleRow, Fila, GrupoCliente } from "./tipos";

export const esPendiente = (s: SaleRow) => s.status === "PENDIENTE";

/**
 * Los datos de la carta: colección, insert y paralela. La categoría (fútbol,
 * básquet…) va solo en la app — en el mensaje al cliente sobra, porque ya sabe
 * lo que compró, y hace más larga cada línea.
 */
export const detalleCarta = (p: SaleRow["items"][number]["product"], conCategoria = true) =>
  [conCategoria ? p.sport : null, p.set, p.insertName, p.parallel].filter(Boolean).join(" · ") || "—";
export const nombreCarta = (item: SaleRow["items"][number]) => item.product.player || item.product.name;

/**
 * Una venta de varias cartas (un lote vendido entero) se muestra en UNA
 * fila: 120 filas iguales con el mismo comprador no dicen nada y tapan el
 * resto. Las sueltas se siguen mostrando una por carta.
 */
export function filasDe(s: SaleRow, conCategoria = true): Fila[] {
  // Una carta cobrada en dos líneas (ver juntarPorCarta) cuenta como una.
  const items = juntarPorCarta(s.items);
  if (items.length > 1) {
    return [
      {
        key: s.id,
        titulo: `${items.length} cartas (vendidas en lote)`,
        detalle: items.map(nombreCarta).join(", "),
        acordado: items.reduce((a, i) => a + Number(i.unitPriceOriginal) * i.quantity, 0),
        costoUsd: items.reduce((a, i) => a + Number(i.costRealUsdSnapshot ?? 0) * i.quantity, 0),
        cobradoUsd: items.reduce((a, i) => a + Number(i.unitPriceUsd) * i.quantity, 0),
        gananciaUsd: items.reduce((a, i) => a + Number(i.profitUsd) * i.quantity, 0),
        acciones: true,
      },
    ];
  }
  return items.map((item, i) => ({
    key: `${s.id}-${i}`,
    titulo: item.quantity > 1 ? `${item.quantity} × ${nombreCarta(item)}` : nombreCarta(item),
    detalle: detalleCarta(item.product, conCategoria),
    acordado: Number(item.unitPriceOriginal) * item.quantity,
    costoUsd: Number(item.costRealUsdSnapshot ?? 0) * item.quantity,
    cobradoUsd: Number(item.unitPriceUsd) * item.quantity,
    gananciaUsd: Number(item.profitUsd) * item.quantity,
    acciones: i === 0,
  }));
}

/**
 * Las ventas de un cliente son las que tienen su ficha; si la venta se anotó
 * sin cliente asociado, se agrupan por el nombre que se escribió.
 */
export const claveCliente = (s: SaleRow) =>
  s.customerId ?? `nombre:${(s.buyerName ?? "").trim().toLowerCase()}`;

/** El pedido del cliente, tal como va a salir en el mensaje (sin categoría). */
export function lineasDeAviso(grupo: GrupoCliente): LineaAviso[] {
  return grupo.ventas.flatMap((s) =>
    filasDe(s, false).map((f) => ({
      nombre: f.titulo,
      detalle: f.detalle === "—" ? null : f.detalle,
      monto: f.acordado,
      moneda: s.currency,
    }))
  );
}

// En la tabla de detalle los montos van siempre con 2 decimales, para que las
// comas queden en columna (montoCorto saca el ",00" y desalinea).
export const dosDecimales = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" });

export const margen = (gananciaUsd: number, cobradoUsd: number) =>
  cobradoUsd > 0 ? porcentaje((gananciaUsd / cobradoUsd) * 100) : "—";
