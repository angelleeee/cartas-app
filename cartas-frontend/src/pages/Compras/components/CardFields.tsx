import { memo } from "react";
import { CARD_CATEGORIES } from "../../../api/types";
import { ComboBox } from "../../../components/ComboBox";
import { esPokemon, IDIOMAS_POKEMON, etiquetasDe, listasDeCarta } from "../cartas";
import type { CardValues, ChecklistOpts } from "../tipos";

/**
 * Las listas de sugerencias que usan las filas de un formulario de muchas
 * cartas, una sola vez cada una (ver CardFields con `listasCompartidas`).
 * Solo se vuelve a dibujar si cambia alguna categoría o colección, no al
 * escribir un jugador.
 */
export const ListasCompartidas = memo(function ListasCompartidas({ firma, opts }: { firma: string; opts: ChecklistOpts }) {
  const listas = new Map<string, () => string[]>();
  // La firma es la lista (en JSON) de pares [categoría, colección] distintos.
  for (const [sport, set] of JSON.parse(firma) as [string, string][]) {
    for (const l of Object.values(listasDeCarta({ sport, set }, opts))) if (!listas.has(l.id)) listas.set(l.id, l.options);
  }
  return (
    <>
      {[...listas].map(([id, options]) => (
        <datalist key={id} id={id}>
          {options().map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      ))}
    </>
  );
});

/** Los campos de una carta (jugador, colección, insert, paralela, categoría). */
export function CardFields({
  card,
  onChange,
  opts,
  cls,
  listasCompartidas = false,
}: {
  card: CardValues;
  onChange: (p: Partial<CardValues>) => void;
  opts: ChecklistOpts;
  cls: string;
  // Las sugerencias vienen de <ListasCompartidas> en vez de una lista propia por campo.
  listasCompartidas?: boolean;
}) {
  const ms = opts.findSet(card.set);
  const et = etiquetasDe(card.sport);
  const listas = listasDeCarta(card, opts);
  const sinLista: string[] = [];
  return (
    <>
      <ComboBox value={card.player} onChange={(v) => onChange({ player: v })} options={listasCompartidas ? sinLista : opts.playerOptionsFor(card.sport)} listId={listasCompartidas ? listas.jugadores.id : undefined} placeholder={et.player} className={cls} />
      <ComboBox value={card.set} onChange={(v) => onChange({ set: v })} options={listasCompartidas ? sinLista : opts.setOptionsFor(card.sport)} listId={listasCompartidas ? listas.colecciones.id : undefined} placeholder={et.set} className={cls} />
      {esPokemon(card.sport) && (
        <input value={card.cardNumber} onChange={(e) => onChange({ cardNumber: e.target.value })} placeholder={et.cardNumber} title={et.ayudaNumero} className={cls} />
      )}
      {esPokemon(card.sport) && (
        <select value={card.language} onChange={(e) => onChange({ language: e.target.value })} title="Idioma de la carta" className={cls}>
          <option value="">Idioma...</option>
          {IDIOMAS_POKEMON.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      )}
      <ComboBox value={card.insertName} onChange={(v) => onChange({ insertName: v })} options={listasCompartidas ? sinLista : ms ? ms.inserts : opts.allInserts} listId={listasCompartidas ? listas.inserts.id : undefined} placeholder={et.insertName} title={et.ayudaInsert} className={cls} />
      <ComboBox value={card.parallel} onChange={(v) => onChange({ parallel: v })} options={listasCompartidas ? sinLista : ms ? ms.parallels : opts.allParallels} listId={listasCompartidas ? listas.paralelas.id : undefined} placeholder={et.parallel} title={et.ayudaParalela} className={cls} />
      <select value={card.sport} onChange={(e) => onChange({ sport: e.target.value })} className={cls}>
        <option value="">Categoría...</option>
        {CARD_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </>
  );
}
