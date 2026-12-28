import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../../api/client";
import { linkWhatsappSinChat } from "../../../aviso";
import { Modal } from "../../../components/Modal";
import { fechaCorta } from "../../../format";
import { LLEGADAS } from "../constantes";
import { estadoInicial } from "../helpers";
import type { EstadoLlegada, ArrivalCard, ArrivalLote, ArrivalsResponse } from "../tipos";

// ---------------------------------------------------------------------------
// Llegadas del envío
// ---------------------------------------------------------------------------

/** Los tres botones de estado de una fila. */
function SelectorLlegada({ value, onChange }: { value: EstadoLlegada; onChange: (v: EstadoLlegada) => void }) {
  return (
    <div className="flex shrink-0">
      {LLEGADAS.map((l, i) => (
        <button
          key={l.value}
          type="button"
          onClick={() => onChange(l.value)}
          className={`text-xs px-2.5 py-1 border whitespace-nowrap transition-colors ${i === 0 ? "rounded-l-md" : "-ml-px"} ${
            i === LLEGADAS.length - 1 ? "rounded-r-md" : ""
          } ${value === l.value ? `${l.activo} font-medium` : "bg-surface text-ink-muted border-border hover:text-ink"}`}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}

/** Una carta o un lote del envío: qué es, en dos renglones, y sus botones siempre a la vista. */
function FilaLlegada({
  titulo,
  cantidad,
  detalle,
  vendida,
  value,
  onChange,
}: {
  titulo: string;
  cantidad?: string | false;
  detalle: string;
  vendida: boolean;
  value: EstadoLlegada;
  onChange: (v: EstadoLlegada) => void;
}) {
  return (
    <li className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-4 gap-y-1.5 px-3 py-2">
      <div className="min-w-0 w-full sm:w-auto sm:flex-1">
        <div className="flex gap-1.5 text-sm">
          <span className="truncate" title={titulo}>
            {titulo}
          </span>
          {cantidad && <span className="text-ink-muted shrink-0">· {cantidad}</span>}
        </div>
        <div className="text-xs text-ink-muted truncate" title={detalle}>
          {detalle}
        </div>
      </div>
      {vendida ? (
        <span className="text-xs text-ink-muted shrink-0">Vendida</span>
      ) : (
        <SelectorLlegada value={value} onChange={onChange} />
      )}
    </li>
  );
}

/** De dónde viene el envío: el vendedor de Card Hobby, o Página amarilla (que no tiene vendedor). */
const origen = (data: ArrivalsResponse) =>
  data.expense.seller?.name ?? (data.expense.category === "PAGINA_AMARILLA" ? "Página amarilla" : "Card Hobby");

/**
 * Modal de "Llegadas": las cartas y lotes que cubre este envío de Card Hobby o
 * de Página amarilla (las que quedaron tildadas en "Recalcular"), para marcar de una cuáles
 * llegaron. Lo normal es que llegue todo junto, así que está el botón "Llegó
 * todo" y después se corrigen las dos o tres que no aparecieron. Si no faltó
 * nada, "Llegó todo y completar" además cierra el envío.
 */
export function LlegadasModal({
  expenseId,
  onClose,
  onDone,
}: {
  expenseId: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [data, setData] = useState<ArrivalsResponse | null>(null);
  const [estados, setEstados] = useState<Record<string, EstadoLlegada>>({});
  // Lo que ya está guardado en la base, para mandar solo lo que cambia.
  const guardados = useRef<Record<string, string>>({});
  const [guardando, setGuardando] = useState(0);
  const [completando, setCompletando] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    api
      .get<ArrivalsResponse>(`/expenses/${expenseId}/arrivals`)
      .then((r) => {
        if (!vigente) return;
        setData(r);
        guardados.current = {
          ...Object.fromEntries(r.cards.map((c) => [c.itemId, c.status])),
          ...Object.fromEntries(r.lotes.map((l) => [l.purchaseId, l.status])),
        };
        setEstados({
          ...Object.fromEntries(r.cards.map((c) => [c.itemId, estadoInicial(c.status)])),
          ...Object.fromEntries(r.lotes.map((l) => [l.purchaseId, estadoInicial(l.status)])),
        });
      })
      .catch((e) => vigente && setErr(e.message));
    return () => {
      vigente = false;
    };
  }, [expenseId]);

  // Las vendidas quedan fuera: su estado lo maneja la venta.
  const editables = useMemo(
    () => ({
      cards: data ? data.cards.filter((c) => c.status !== "VENDIDO") : [],
      lotes: data ? data.lotes.filter((l) => l.status !== "VENDIDO") : [],
    }),
    [data]
  );
  const esLote = useMemo(() => new Set(editables.lotes.map((l) => l.purchaseId)), [editables]);

  /**
   * Cada cambio se guarda en el momento: se muestra enseguida y, si el
   * servidor lo rechaza, vuelve a como estaba. Devuelve si quedó guardado.
   */
  async function marcar(nuevos: Record<string, EstadoLlegada>): Promise<boolean> {
    const ids = Object.keys(nuevos).filter((id) => guardados.current[id] !== nuevos[id]);
    const anteriores = Object.fromEntries(Object.keys(nuevos).map((id) => [id, estados[id]]));
    setEstados((prev) => ({ ...prev, ...nuevos }));
    if (ids.length === 0) return true;
    setErr(null);
    setGuardando((n) => n + 1);
    try {
      await api.put(`/expenses/${expenseId}/arrivals`, {
        cards: ids.filter((id) => !esLote.has(id)).map((itemId) => ({ itemId, status: nuevos[itemId] })),
        lotes: ids.filter((id) => esLote.has(id)).map((purchaseId) => ({ purchaseId, status: nuevos[purchaseId] })),
      });
      for (const id of ids) guardados.current[id] = nuevos[id];
      return true;
    } catch (e: any) {
      setErr(`No se pudo guardar: ${e.message}`);
      setEstados((prev) => ({ ...prev, ...anteriores }));
      return false;
    } finally {
      setGuardando((n) => n - 1);
    }
  }

  const marcarTodo = (v: EstadoLlegada) =>
    marcar(
      Object.fromEntries([...editables.cards.map((c) => c.itemId), ...editables.lotes.map((l) => l.purchaseId)].map((id) => [id, v]))
    );

  const cuenta = (v: EstadoLlegada) =>
    editables.cards.filter((c) => estados[c.itemId] === v).length +
    editables.lotes.filter((l) => estados[l.purchaseId] === v).length;

  const completado = !!data?.expense.arrivalsCompletedAt;

  // "Completado" da por terminado el envío (la fila queda en verde en Gastos);
  // si ya lo estaba, lo vuelve a abrir.
  async function completar() {
    const enCamino = cuenta("ENVIADO_DEPOSITO");
    if (
      !completado &&
      enCamino > 0 &&
      !confirm(`Quedan ${enCamino} carta(s) «En camino». ¿Dar el envío por completado igual?`)
    )
      return;
    setCompletando(true);
    await guardarCompletado(!completado, completado ? "El envío volvió a quedar abierto" : "Envío completado");
  }

  async function guardarCompletado(completed: boolean, mensaje: string) {
    setErr(null);
    try {
      await api.put(`/expenses/${expenseId}/arrivals/completed`, { completed });
      onDone(mensaje);
    } catch (e: any) {
      setErr(e.message);
      setCompletando(false);
    }
  }

  // Lo de siempre en un toque: marca todo como llegado y da el envío por
  // completado. Si las llegadas no se pudieron guardar, no lo completa.
  async function llegoTodoYCompletar() {
    const noLlegaron = cuenta("NO_LLEGADO");
    if (noLlegaron > 0 && !confirm(`Hay ${noLlegaron} marcada(s) como «No llegó». ¿Marcarlas también como llegadas?`)) return;
    setCompletando(true);
    if (await marcarTodo("RECIBIDO_DEPOSITO")) await guardarCompletado(true, "Llegó todo: envío completado");
    else setCompletando(false);
  }

  const detalle = (c: ArrivalCard) =>
    [[c.set, c.insertName, c.parallel].filter(Boolean).join(" · ") || c.sport, fechaCorta(c.purchaseDate)].filter(Boolean).join(" · ");
  const detalleLote = (l: ArrivalLote) =>
    [
      fechaCorta(l.purchaseDate),
      l.cargadas + l.noLlegaron < l.cantidad && `${l.cargadas} de ${l.cantidad} cargadas`,
      l.noLlegaron > 0 && `${l.noLlegaron} no llegaron`,
    ]
      .filter(Boolean)
      .join(" · ");
  const vacio = !!data && data.cards.length === 0 && data.lotes.length === 0;

  /**
   * El listado del envío para mandar por WhatsApp, agrupado por estado con lo
   * que está marcado en pantalla (aunque todavía no se haya guardado).
   */
  function mensajeWhatsapp() {
    if (!data) return "";
    const grupos: { titulo: string; lineas: string[] }[] = [
      { titulo: "Llegaron", lineas: [] },
      { titulo: "No llegaron", lineas: [] },
      { titulo: "En camino", lineas: [] },
      { titulo: "Vendidas", lineas: [] },
    ];
    const grupo = (status: string, estado: EstadoLlegada | undefined) =>
      status === "VENDIDO"
        ? grupos[3]
        : estado === "RECIBIDO_DEPOSITO"
          ? grupos[0]
          : estado === "NO_LLEGADO"
            ? grupos[1]
            : grupos[2];

    for (const l of data.lotes) {
      grupo(l.status, estados[l.purchaseId]).lineas.push(`• Lote «${l.name}» (${l.cantidad} cartas)`);
    }
    for (const c of data.cards) {
      const extra = [c.set, c.insertName, c.parallel].filter(Boolean).join(" · ");
      grupo(c.status, estados[c.itemId]).lineas.push(
        `• ${c.player || c.name}${extra ? ` — ${extra}` : ""}${c.quantity > 1 ? ` x${c.quantity}` : ""}`
      );
    }

    const encabezado = `Envío de ${origen(data)} del ${fechaCorta(data.expense.date)}`;
    const cuerpo = grupos
      .filter((g) => g.lineas.length > 0)
      .map((g) => `*${g.titulo} (${g.lineas.length})*\n${g.lineas.join("\n")}`);
    return [encabezado, ...cuerpo].join("\n\n");
  }

  return (
    <Modal title="Llegadas del envío" onClose={onClose} medium>
      <div className="space-y-3">
        <p className="text-sm text-ink-muted -mt-3">
          {data ? origen(data) : "—"}
          {data && ` · ${fechaCorta(data.expense.date)}`}
        </p>

        {err && <p className="text-negative text-sm">{err}</p>}

        {!data ? (
          <p className="text-sm text-ink-muted">Buscando las cartas del envío...</p>
        ) : vacio ? (
          <p className="text-sm text-ink-muted">
            Este envío todavía no tiene cartas asignadas. Usá <b>Recalcular</b> para elegir cuáles entraron y
            después volvé acá a marcar las llegadas.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {!completado && (
                <button
                  type="button"
                  onClick={llegoTodoYCompletar}
                  disabled={completando || guardando > 0}
                  className="text-xs px-2.5 py-1 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
                  title="Marca todo como llegado y da el envío por completado"
                >
                  Llegó todo y completar
                </button>
              )}
              <button
                type="button"
                onClick={() => marcarTodo("RECIBIDO_DEPOSITO")}
                className="text-xs px-2.5 py-1 rounded-md border border-border text-ink-muted hover:text-ink"
                title="Marca todo como llegado y deja el envío abierto, para corregir lo que no vino"
              >
                Llegó todo
              </button>
              <button
                type="button"
                onClick={() => marcarTodo("ENVIADO_DEPOSITO")}
                className="text-xs px-2.5 py-1 rounded-md border border-border text-ink-muted hover:text-ink"
              >
                Volver a «en camino»
              </button>
              <button
                type="button"
                onClick={() => (window.location.href = linkWhatsappSinChat(mensajeWhatsapp()))}
                className="text-xs px-2.5 py-1 rounded-md border border-positive/30 text-positive hover:bg-positive-soft sm:ml-auto"
                title="Abre WhatsApp con el listado de cartas del envío; elegís a quién mandarlo"
              >
                Enviar por WhatsApp
              </button>
            </div>

            <ul className="border border-border rounded-md max-h-[50vh] overflow-y-auto divide-y divide-border">
              {data.lotes.map((l) => (
                <FilaLlegada
                  key={l.purchaseId}
                  titulo={`📦 ${l.name}`}
                  cantidad={`${l.cantidad} cartas`}
                  detalle={detalleLote(l)}
                  vendida={l.status === "VENDIDO"}
                  value={estados[l.purchaseId] ?? "ENVIADO_DEPOSITO"}
                  onChange={(v) => marcar({ [l.purchaseId]: v })}
                />
              ))}
              {data.cards.map((c) => (
                <FilaLlegada
                  key={c.itemId}
                  titulo={c.player || c.name}
                  cantidad={c.quantity > 1 && `x${c.quantity}`}
                  detalle={detalle(c)}
                  vendida={c.status === "VENDIDO"}
                  value={estados[c.itemId] ?? "ENVIADO_DEPOSITO"}
                  onChange={(v) => marcar({ [c.itemId]: v })}
                />
              ))}
            </ul>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-xs text-ink-muted" title="Cada cambio se guarda solo">
            {guardando > 0
              ? "Guardando..."
              : [
                  `${cuenta("RECIBIDO_DEPOSITO")} llegaron`,
                  cuenta("ENVIADO_DEPOSITO") > 0 && `${cuenta("ENVIADO_DEPOSITO")} en camino`,
                  cuenta("NO_LLEGADO") > 0 && `${cuenta("NO_LLEGADO")} no llegaron`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </span>
          <div className="flex gap-2">
            <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
              Cerrar
            </button>
            <button
              onClick={completar}
              disabled={completando || guardando > 0 || !data || vacio}
              className={`text-sm px-4 py-2 rounded-md font-medium disabled:opacity-50 ${
                completado
                  ? "border border-positive/30 text-positive hover:bg-positive-soft"
                  : "bg-ink text-white hover:bg-ink-soft"
              }`}
              title={
                completado
                  ? "El envío está completado; tocá para volver a abrirlo"
                  : "Da por terminado este envío: la fila queda en verde en Gastos"
              }
            >
              {completando ? "Guardando..." : completado ? "✓ Completado · reabrir" : "Completado"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
