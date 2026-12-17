import { MAX_CARTAS_LOTE } from "./constantes";
import type { PurchaseRow } from "./tipos";

// ---- Lote completo ----
// La lista de un set se pega tal cual viene del checklist: un jugador por
// línea, a veces con el número adelante ("12 - Messi", "#12 Messi", "12. Messi").
// Se separa el número del nombre y se descartan las líneas vacías.
//
// Un set puede traer varios inserts (ej: el team set de Argentina, 50 cartas
// entre 5 inserts). Cada uno arranca con una línea con su nombre y los
// jugadores que siguen son de ese insert; los de antes del primero son del
// insert elegido arriba (o Base). El título se reconoce:
// - si termina en ":" o va entre corchetes ("Golazo:" o "[Golazo]"), siempre;
// - si la lista viene numerada, cualquier línea sin número ("Block"), que es
//   como vienen los checklists copiados de internet.
const NUMERO_Y_JUGADOR = /^#?\s*(\d{1,5})\s*(?:[-–—.:)]|\s)\s*(.+)$/;
const TITULO_INSERT = /^\[(.*)\]$|^(\D.*?):$/;

type JugadorLote = { player: string; number: string; insertName: string };

export function parsearJugadores(texto: string, insertInicial: string): JugadorLote[] {
  const lineas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const numerada = (l: string) => {
    const m = NUMERO_Y_JUGADOR.exec(l);
    return m && m[2].trim() ? m : null;
  };
  const listaNumerada = lineas.some((l) => numerada(l) && !TITULO_INSERT.test(l));

  let insertName = insertInicial;
  const jugadores: JugadorLote[] = [];
  for (const linea of lineas) {
    const titulo = TITULO_INSERT.exec(linea);
    const m = numerada(linea);
    if (titulo || (listaNumerada && !m)) {
      insertName = (titulo ? (titulo[1] ?? titulo[2]) : linea).trim() || "Base";
      continue;
    }
    // Un nombre que arranca con número y nada más (raro) queda como nombre.
    if (m) jugadores.push({ number: m[1], player: m[2].trim(), insertName });
    else jugadores.push({ number: "", player: linea, insertName });
  }
  return jugadores;
}

/** El insert de un lote completo; si sus cartas son de varios, todos ("Base + Golazo"). */
export function insertsDeLote(lote: PurchaseRow): string | null {
  const deLasCartas = [...new Set(lote.items.map((i) => i.product.insertName || "Base"))];
  return deLasCartas.length > 1 ? deLasCartas.join(" + ") : lote.lotInsert;
}

/** Cuántas cartas trae la lista de cada insert, en el orden en que aparecen. */
export function cartasPorInsert(jugadores: JugadorLote[]): [string, number][] {
  const conteo = new Map<string, number>();
  for (const j of jugadores) conteo.set(j.insertName, (conteo.get(j.insertName) ?? 0) + 1);
  return [...conteo];
}

// ---- Lotes sin detalle ----
// Precio del lote, en la moneda de la compra. El envío del vendedor no va
// acá: se carga en Gastos y se reparte con Recalcular.
export const totalLote = (p: PurchaseRow) => Number(p.lotTotalOriginal ?? 0);
// Entre cuántas cartas se divide: la cantidad comprada (un lote viejo sin
// cantidad, entre las cargadas).
export const divisorLote = (p: PurchaseRow, extra = 0) => p.lotQuantity ?? p.items.length + extra;
// Cuántas cartas más se pueden cargar en el lote.
export const lugarEnLote = (p: PurchaseRow) =>
  p.lotQuantity != null ? Math.max(p.lotQuantity - p.items.length - (p.lotMissingQty ?? 0), 0) : MAX_CARTAS_LOTE;
export const aUsd = (p: PurchaseRow, monto: number) => (p.currency === "USD" ? monto : monto * (Number(p.exchangeRate) || 1));
// Cartas del lote que siguen libres: las que ya se vendieron (o están
// reservadas) sueltas no entran en la venta del lote.
export const cartasVendibles = (p: PurchaseRow) => p.items.filter((i) => (i.product.saleItems?.length ?? 0) === 0);
// De esas, las que no están disponibles: con alguna, el lote se reserva en vez de venderse.
export const vendiblesSinLlegar = (p: PurchaseRow) =>
  cartasVendibles(p).filter((i) => i.status !== "RECIBIDO_DEPOSITO" && i.status !== "DISPONIBLE").length;
// Pendiente = todavía no se cargaron todas sus cartas.
export const lotePendiente = (p: PurchaseRow) =>
  p.lotQuantity != null ? lugarEnLote(p) > 0 : p.items.length === 0;
// Activo = queda algo por hacer con el lote: cartas por cargar, o cartas sin
// vender (se puede vender entero). Si no, se oculta salvo que se pidan todos.
// Un lote desarmado ya no se maneja como lote: sus cartas se venden sueltas.
export const loteActivo = (p: PurchaseRow) =>
  !p.lotDisassembledAt && (lotePendiente(p) || cartasVendibles(p).length > 0);

// Un lote sin detalle, al completarse, deja de ser lote: lo avisa al guardar.
export const avisoSueltas = (antes: PurchaseRow, guardado: { lotDisassembledAt: string | null }) =>
  !antes.lotDisassembledAt && guardado.lotDisassembledAt ? " Ya no falta ninguna: las cartas del lote ahora son individuales." : "";
