import { emptyForm, newCard } from "./cartas";
import type { CardDraft, CardValues } from "./tipos";

// ---- Borrador del formulario ----
// El formulario vive en el estado de React: cambiar de pestaña desmonta la
// página y se pierde todo lo cargado. Un lote de 50 cartas es demasiado
// trabajo para perderlo por un clic, así que el borrador se guarda en el
// navegador y se restaura al volver (también sobrevive a recargar con F5).
export const DRAFT_KEY = "cartas:compras:borrador";

export interface Draft {
  form: ReturnType<typeof emptyForm>;
  cards: CardDraft[];
  qtyText: string;
  activeIdx: number;
}

// Solo se guarda si hay algo que costaría volver a escribir. El vendedor, la
// fecha o la tasa por sí solos no son un borrador: si se guardaran, al volver
// unos días después la fecha quedaría vieja sin que se note.
export const valeLaPena = (d: Draft) =>
  Boolean(
    d.form.price.trim() ||
      d.form.accName.trim() ||
      d.form.accDescription.trim() ||
      d.form.lotName.trim() ||
      d.form.lotSet.trim() ||
      d.form.lotPlayers.trim() ||
      d.cards.some((c) => c.player.trim() || c.insertName.trim() || c.parallel.trim())
  );

export function leerBorrador(): Draft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<Draft>;
    if (!Array.isArray(d.cards) || d.cards.length === 0) return null;
    // newCard() reasigna el uid: los del borrador vienen de otra sesión y
    // chocarían con los de las cartas nuevas (se usan como key de React).
    const cards = d.cards.map((c) => newCard(c));
    // Se mezcla sobre el formulario vacío para que un borrador viejo (de
    // antes de agregar un campo) no deje campos en undefined.
    return {
      form: { ...emptyForm(""), ...d.form },
      cards,
      qtyText: typeof d.qtyText === "string" ? d.qtyText : String(cards.length),
      activeIdx: Math.min(Math.max(Number(d.activeIdx) || 0, 0), cards.length - 1),
    };
  } catch {
    // localStorage bloqueado (modo privado) o JSON corrupto: se arranca limpio.
    return null;
  }
}

export function borrarBorrador() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Sin localStorage no hay nada que borrar.
  }
}

// ---- Borrador de «Cargar cartas» de un lote ----
// Uno por lote: se puede dejar uno a medio cargar y seguir con otro.
const claveLote = (loteId: string) => `cartas:lote:${loteId}:borrador`;

export interface BorradorLote {
  cards: CardDraft[];
  noLlegaron: number;
}

const CAMPOS: (keyof CardValues)[] = ["player", "set", "cardNumber", "language", "insertName", "parallel", "sport"];

/** Si en la fila se escribió algo, además de lo que ya venía puesto del lote. */
const tieneAlgo = (c: CardDraft, base?: Partial<CardValues>) =>
  CAMPOS.some((k) => (c[k] ?? "").trim() !== (base?.[k] ?? "").trim());

export const valeLaPenaLote = (d: BorradorLote, base?: Partial<CardValues>) =>
  d.noLlegaron > 0 || d.cards.some((c) => tieneAlgo(c, base));

/**
 * Lo que se estaba cargando en este lote. `lugares` son los espacios que le
 * quedan hoy (null si el lote no tiene cantidad): si cambiaron desde que se
 * guardó, se ajustan las filas vacías; lo escrito no se toca.
 */
export function leerBorradorLote(
  loteId: string,
  lugares: number | null,
  base?: Partial<CardValues>
): BorradorLote | null {
  if (lugares === 0) return null;
  try {
    const raw = localStorage.getItem(claveLote(loteId));
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<BorradorLote>;
    if (!Array.isArray(d.cards)) return null;
    let cards = d.cards.map((c) => newCard(c));
    let noLlegaron = Math.max(Number(d.noLlegaron) || 0, 0);
    if (lugares !== null) {
      const escritas = cards.filter((c) => tieneAlgo(c, base)).length;
      noLlegaron = Math.min(noLlegaron, Math.max(lugares - escritas, 0));
      let sobran = cards.length + noLlegaron - lugares;
      for (let i = cards.length - 1; i >= 0 && sobran > 0; i--) {
        if (tieneAlgo(cards[i], base)) continue;
        cards = cards.filter((_, j) => j !== i);
        sobran--;
      }
      while (cards.length + noLlegaron < lugares) cards.push(newCard(base));
    }
    const borrador = { cards, noLlegaron };
    return valeLaPenaLote(borrador, base) ? borrador : null;
  } catch {
    return null;
  }
}

export function guardarBorradorLote(loteId: string, d: BorradorLote, base?: Partial<CardValues>) {
  try {
    if (valeLaPenaLote(d, base)) localStorage.setItem(claveLote(loteId), JSON.stringify(d));
    else localStorage.removeItem(claveLote(loteId));
  } catch {
    // Sin espacio o en modo privado no se puede guardar, pero la carga sigue.
  }
}

export function borrarBorradorLote(loteId: string) {
  try {
    localStorage.removeItem(claveLote(loteId));
  } catch {
    // Sin localStorage no hay nada que borrar.
  }
}
