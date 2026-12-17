import { emptyForm, newCard } from "./cartas";
import type { CardDraft } from "./tipos";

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
