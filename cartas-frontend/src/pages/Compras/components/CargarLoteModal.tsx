import { memo, useEffect, useMemo, useState } from "react";
import { api } from "../../../api/client";
import { Modal } from "../../../components/Modal";
import { CURRENCY_SYMBOL, montoCorto } from "../../../format";
import { borrarBorradorLote, guardarBorradorLote, leerBorradorLote } from "../borrador";
import { esPokemon, newCard, firmaDeListas } from "../cartas";
import { MAX_CARTAS_LOTE, modalInputCls } from "../constantes";
import { totalLote, divisorLote, lugarEnLote, aUsd } from "../lotes";
import type { PurchaseRow, CardValues, CardDraft, ChecklistOpts } from "../tipos";
import { ListasCompartidas, CardFields } from "./CardFields";

/**
 * Cargar las cartas que llegaron en un lote. Muestra un espacio por cada carta
 * que falta cargar (cantidad − cargadas − las que no llegaron). «Quitar celda»
 * saca un espacio y lo anota como carta que no llegó: su parte del precio se
 * pierde, porque el lote se sigue dividiendo por la cantidad comprada.
 * Solo se guardan las filas con jugador; las vacías quedan para después.
 * Lo escrito queda como borrador en el navegador: cerrar la ventana no lo pierde.
 */
interface AccionesFilaLote {
  patch: (i: number, p: Partial<CardValues>) => void;
  quitarNoLlego: (i: number) => void;
  quitarFila: (i: number) => void;
}

/** Una fila del modal «Cargar cartas»: solo se redibuja si cambia su carta. */
const FilaCargaLote = memo(function FilaCargaLote({
  card,
  indice,
  numero,
  opts,
  quitar,
  acciones,
}: {
  card: CardDraft;
  indice: number;
  numero: number;
  opts: ChecklistOpts;
  quitar: "no-llego" | "fila" | null;
  acciones: AccionesFilaLote;
}) {
  return (
    <div className="flex items-start gap-2">
      <span className="text-xs text-ink-muted w-7 shrink-0 text-right pt-2.5">{numero}.</span>
      <div className={`grid grid-cols-2 ${esPokemon(card.sport) ? "md:grid-cols-7" : "md:grid-cols-5"} gap-2 flex-1`}>
        <CardFields
          card={card}
          onChange={(p) => acciones.patch(indice, p)}
          opts={opts}
          cls={modalInputCls}
          listasCompartidas
        />
      </div>
      {quitar === "no-llego" && (
        <button
          type="button"
          onClick={() => acciones.quitarNoLlego(indice)}
          className="text-ink-muted hover:text-negative px-1 pt-2"
          title="Quitar esta celda: la carta no llegó"
        >
          ✕
        </button>
      )}
      {quitar === "fila" && (
        <button
          type="button"
          onClick={() => acciones.quitarFila(indice)}
          className="text-ink-muted hover:text-negative px-1 pt-2"
          title="Quitar esta fila"
        >
          ✕
        </button>
      )}
    </div>
  );
});

export function CargarLoteModal({
  lote,
  opts,
  onClose,
  onDone,
}: {
  lote: PurchaseRow;
  opts: ChecklistOpts;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const cargadas = lote.items.length;
  const lugares = lugarEnLote(lote);
  // Las filas nuevas ya vienen con la colección: la del lote si es un lote
  // completo, o la de la última carta cargada. Así solo se escribe el jugador.
  const ultima = lote.items[lote.items.length - 1]?.product;
  const base: Partial<CardValues> | undefined = lote.lotSet
    ? {
        sport: lote.lotSport ?? "",
        set: lote.lotSet,
        insertName: lote.lotInsert ?? "",
        parallel: lote.lotParallel ?? "",
      }
    : ultima
      ? { sport: ultima.sport ?? "", set: ultima.set ?? "" }
      : undefined;
  const filasVacias = () => Array.from({ length: lote.lotQuantity != null ? lugares : 1 }, () => newCard(base));
  const [borrador] = useState(() => leerBorradorLote(lote.id, lote.lotQuantity != null ? lugares : null, base));
  const [avisoBorrador, setAvisoBorrador] = useState(borrador != null);
  const [cards, setCards] = useState<CardDraft[]>(() => borrador?.cards ?? filasVacias());
  // Celdas quitadas en esta carga = cartas que no llegaron.
  const [noLlegaron, setNoLlegaron] = useState(() => borrador?.noLlegaron ?? 0);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Cada cambio queda guardado en el navegador hasta que se carguen las cartas.
  useEffect(() => {
    guardarBorradorLote(lote.id, { cards, noLlegaron }, base);
    // `base` sale del lote, que no cambia con la ventana abierta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lote.id, cards, noLlegaron]);

  function descartarBorrador() {
    setCards(filasVacias());
    setNoLlegaron(0);
    setAvisoBorrador(false);
  }

  // Las filas reciben siempre este mismo objeto (solo usa los setters, que no
  // cambian): al escribir en una, solo esa se vuelve a dibujar. Con 40 filas,
  // redibujarlas todas trababa el tipeo.
  const accionesFila = useMemo<AccionesFilaLote>(
    () => ({
      patch: (i, p) => setCards((cs) => cs.map((c, j) => (j === i ? { ...c, ...p } : c))),
      quitarNoLlego: (i) => {
        setCards((cs) => cs.filter((_, j) => j !== i));
        setNoLlegaron((n) => n + 1);
      },
      quitarFila: (i) => setCards((cs) => cs.filter((_, j) => j !== i)),
    }),
    []
  );
  const tieneJugador = (c: CardDraft) => c.player.trim() !== "";
  const completas = cards.filter(tieneJugador);
  const total = totalLote(lote);
  const divisor = divisorLote(lote, completas.length);

  // Quita una celda: la vacía de más abajo (o la última, si están todas completas).
  function quitarCelda() {
    setCards((cs) => {
      if (cs.length === 0) return cs;
      let idx = -1;
      for (let i = cs.length - 1; i >= 0; i--) {
        if (!tieneJugador(cs[i])) {
          idx = i;
          break;
        }
      }
      const quitar = idx === -1 ? cs.length - 1 : idx;
      return cs.filter((_, j) => j !== quitar);
    });
    setNoLlegaron((n) => n + 1);
  }
  function deshacerCelda() {
    setCards((cs) => [...cs, newCard(base)]);
    setNoLlegaron((n) => Math.max(n - 1, 0));
  }

  async function guardar() {
    setErr(null);
    setSaving(true);
    try {
      await api.post(`/purchases/lots/${lote.id}/cards`, {
        cards: completas.map(({ uid: _uid, ...c }) => c),
        noLlegaron,
      });
      borrarBorradorLote(lote.id);
      const partes = [
        completas.length > 0 && `${completas.length} carta(s) agregadas`,
        noLlegaron > 0 && `${noLlegaron} anotada(s) como que no llegaron`,
      ].filter(Boolean);
      onDone(`${partes.join(" y ")}.`);
    } catch (e: any) {
      setErr(e.message);
      setSaving(false);
    }
  }

  const sinLugar = lote.lotQuantity != null && lugares === 0;
  // Con esta carga no queda ninguna por cargar.
  const seCompleta =
    !lote.lotDisassembledAt &&
    lote.lotQuantity != null &&
    !sinLugar &&
    cargadas + completas.length > 0 &&
    completas.length + noLlegaron === lugares;

  return (
    <Modal title={`Cargar cartas · ${lote.lotName || "lote"}`} onClose={onClose} wide>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          {lote.lotQuantity != null && (
            <>
              Lote de <b className="text-ink">{lote.lotQuantity}</b> cartas: {cargadas} cargadas
              {lote.lotMissingQty > 0 && `, ${lote.lotMissingQty} no llegaron`} ·{" "}
              <b className="text-ink">{lugares} espacios para cargar</b>.{" "}
            </>
          )}
          {CURRENCY_SYMBOL[lote.currency]} {montoCorto(total)} / {divisor} ={" "}
          <b className="text-ink">US$ {montoCorto(aUsd(lote, total) / Math.max(divisor, 1))} por carta</b>
          {lote.lotShipping ? ", más su parte del envío" : ""}. Solo se guardan las filas con jugador; las vacías quedan
          para la próxima.
        </p>

        {avisoBorrador && (
          <div className="flex flex-wrap items-center gap-3 bg-gold-soft/40 border border-gold-soft rounded-lg px-3 py-2 text-sm">
            <span className="flex-1">Se restauró lo que estabas cargando.</span>
            <button
              type="button"
              onClick={descartarBorrador}
              className="text-xs border border-gold-soft rounded-md px-2 py-1 hover:bg-gold-soft"
            >
              Descartar y empezar de cero
            </button>
            <button
              type="button"
              onClick={() => setAvisoBorrador(false)}
              className="text-ink-muted hover:text-ink"
              title="Ocultar este aviso"
            >
              ✕
            </button>
          </div>
        )}

        {lote.lotQuantity != null && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={quitarCelda}
              disabled={cards.length === 0}
              className="text-xs border border-negative/40 text-negative rounded-md px-2.5 py-1.5 hover:bg-negative-soft disabled:opacity-40"
              title="Saca un espacio: esa carta no llegó"
            >
              − Quitar celda (no llegó)
            </button>
            {noLlegaron > 0 && (
              <>
                <span className="text-xs text-negative">No llegaron: {noLlegaron}</span>
                <button type="button" onClick={deshacerCelda} className="text-xs text-ink-muted hover:text-ink underline">
                  deshacer
                </button>
              </>
            )}
            <span className="text-xs text-ink-muted ml-auto">
              {completas.length} de {cards.length} completas
            </span>
          </div>
        )}

        {sinLugar ? (
          <p className="text-sm text-ink-muted">Este lote ya no tiene espacios: todas sus cartas están cargadas o no llegaron.</p>
        ) : (
          <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-1">
            <ListasCompartidas firma={firmaDeListas(cards)} opts={opts} />
            {cards.map((card, i) => (
              <FilaCargaLote
                key={card.uid}
                card={card}
                indice={i}
                numero={cargadas + i + 1}
                opts={opts}
                quitar={lote.lotQuantity != null ? "no-llego" : cards.length > 1 ? "fila" : null}
                acciones={accionesFila}
              />
            ))}
          </div>
        )}

        {/* Lote viejo sin cantidad: se agregan filas a mano. */}
        {lote.lotQuantity == null && cards.length < MAX_CARTAS_LOTE && (
          <button
            type="button"
            onClick={() => setCards((cs) => [...cs, newCard(base)])}
            className="text-xs text-gold-dark hover:underline"
          >
            + Otra carta
          </button>
        )}

        {seCompleta && (
          <p className="text-xs text-gold-dark">
            Con estas no queda ninguna por cargar. El lote sigue en Compras hasta que toques «Desarmar lote».
          </p>
        )}
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <span className="text-xs text-ink-muted mr-auto">Lo que escribís queda guardado aunque cierres.</span>
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
            Cerrar
          </button>
          <button
            onClick={guardar}
            disabled={saving || (completas.length === 0 && noLlegaron === 0)}
            className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
          >
            {saving
              ? "Guardando..."
              : [
                  completas.length > 0 && `Agregar ${completas.length} carta(s)`,
                  noLlegaron > 0 && `anotar ${noLlegaron} que no llegaron`,
                ]
                  .filter(Boolean)
                  .join(" y ") || "Guardar"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
