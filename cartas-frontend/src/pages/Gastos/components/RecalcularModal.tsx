import { useEffect, useMemo, useState } from "react";
import { api } from "../../../api/client";
import { Modal } from "../../../components/Modal";
import { fechaCorta, montoCorto } from "../../../format";
import { RANGO_LABEL } from "../constantes";
import { usdPorCarta } from "../helpers";
import type { Candidato, CandidatosResponse } from "../tipos";

/**
 * Modal de "Recalcular": muestra las cartas compradas al mismo vendedor (Card
 * Hobby) o a cualquiera (Página amarilla) dentro
 * de un rango de días (3 por defecto) antes o después de la fecha del gasto, y
 * reparte el costo del envío entre las que se elijan. Sirve para re-armar el grupo cuando el envío llevó más cartas
 * que las que se habían agrupado al pagarlo.
 */
export function RecalcularModal({
  expenseId,
  onClose,
  onDone,
}: {
  expenseId: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [days, setDays] = useState(3);
  const [data, setData] = useState<CandidatosResponse | null>(null);
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  const [lotesElegidos, setLotesElegidos] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    api
      .get<CandidatosResponse>(`/expenses/${expenseId}/distribution-candidates?days=${days}`)
      .then((r) => {
        if (!vigente) return;
        setErr(null);
        setData(r);
        // Al cambiar el rango se mantiene lo ya tildado y se agregan las
        // nuevas que vengan marcadas desde el backend.
        setElegidas((prev) => {
          const next = new Set(prev);
          for (const c of r.cards) if (c.incluida) next.add(c.productId);
          return next;
        });
        setLotesElegidos((prev) => {
          const next = new Set(prev);
          for (const l of r.lotes) if (l.incluido) next.add(l.purchaseId);
          return next;
        });
      })
      .catch((e) => vigente && setErr(e.message));
    return () => {
      vigente = false;
    };
  }, [expenseId, days]);

  const alternar = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };
  const toggle = (productId: string) => setElegidas((prev) => alternar(prev, productId));
  const toggleLote = (purchaseId: string) => setLotesElegidos((prev) => alternar(prev, purchaseId));

  // Seleccionar todos (o quitarlos, si ya están todos). Lo que ya tiene el
  // envío de otro gasto ni siquiera viene en la lista.
  const cartasElegibles = data ? data.cards : [];
  const lotesElegibles = data ? data.lotes : [];
  const todosElegidos =
    cartasElegibles.length + lotesElegibles.length > 0 &&
    cartasElegibles.every((c) => elegidas.has(c.productId)) &&
    lotesElegibles.every((l) => lotesElegidos.has(l.purchaseId));
  function seleccionarTodos() {
    setElegidas(todosElegidos ? new Set() : new Set(cartasElegibles.map((c) => c.productId)));
    setLotesElegidos(todosElegidos ? new Set() : new Set(lotesElegibles.map((l) => l.purchaseId)));
  }

  const seleccionadas = useMemo(
    () => (data ? data.cards.filter((c) => elegidas.has(c.productId)) : []),
    [data, elegidas]
  );
  const lotesSeleccionados = useMemo(
    () => (data ? data.lotes.filter((l) => lotesElegidos.has(l.purchaseId)) : []),
    [data, lotesElegidos]
  );
  // Envío / cantidad total de cartas: las sueltas por su cantidad y cada lote
  // por su cantidad comprada.
  const cartasLotes = lotesSeleccionados.reduce((a, l) => a + l.cantidad, 0);
  const unidades = seleccionadas.reduce((a, c) => a + c.quantity, 0) + cartasLotes;
  const totalUsd = data ? Number(data.expense.amountUsd) : 0;
  const porCarta = unidades > 0 ? totalUsd / unidades : 0;

  async function guardar() {
    setSaving(true);
    setErr(null);
    try {
      const r = await api.post<{ pesoTotal: number; porCarta: number }>(`/expenses/${expenseId}/distribute`, {
        productIds: seleccionadas.map((c) => c.productId),
        lotIds: lotesSeleccionados.map((l) => l.purchaseId),
      });
      onDone(
        r.pesoTotal > 0
          ? `Envío repartido entre ${r.pesoTotal} carta(s): US$ ${usdPorCarta(r.porCarta)} cada una`
          : "El envío quedó sin repartir"
      );
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  // Página amarilla no tiene vendedor: la lista trae compras de todos, así
  // que cada fila dice de quién es.
  const porVendedor = data?.expense.category !== "PAGINA_AMARILLA";
  const deQuien = (vendedor: string | null) => (!porVendedor && vendedor ? ` · ${vendedor}` : "");

  const detalle = (c: Candidato) => [c.sport, c.set, c.insertName, c.parallel].filter(Boolean).join(" · ") || "—";

  return (
    <Modal title="Recalcular reparto del envío" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          {porVendedor ? (
            <>
              Cartas y lotes comprados a <b>{data?.expense.seller?.name ?? "—"}</b> dentro de los días elegidos,
            </>
          ) : (
            <>Cartas y lotes de todas las compras hechas dentro de los días elegidos,</>
          )}{" "}
          antes o después de la fecha del gasto. No se listan las que ya tienen el envío de otro gasto. Tildá lo que
          entró en este envío: el costo se divide por la cantidad total de cartas (un lote cuenta por su cantidad,
          aunque todavía no tenga cartas cargadas).
        </p>

        <div className="flex flex-wrap items-center gap-1.5">
          {(data?.rango.opciones ?? [3, 7, 15, 30, 60]).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                days === d
                  ? "bg-ink text-white border-ink"
                  : "bg-surface text-ink-muted border-border hover:border-ink/40"
              }`}
            >
              {RANGO_LABEL[d] ?? `${d} días`}
            </button>
          ))}
          {data && (
            <span className="text-xs text-ink-muted ml-1">
              {fechaCorta(data.rango.desde)} →{" "}
              {fechaCorta(data.rango.hasta)}
            </span>
          )}
        </div>

        {err && <p className="text-negative text-sm">{err}</p>}

        {data && cartasElegibles.length + lotesElegibles.length > 0 && (
          <label className="flex items-center gap-2 text-sm cursor-pointer w-fit">
            <input type="checkbox" checked={todosElegidos} onChange={seleccionarTodos} />
            {todosElegidos ? "Quitar todos" : "Seleccionar todos"}
            <span className="text-xs text-ink-muted">
              ({cartasElegibles.length} carta(s){lotesElegibles.length > 0 ? `, ${lotesElegibles.length} lote(s)` : ""})
            </span>
          </label>
        )}

        {!data ? (
          <p className="text-sm text-ink-muted">Buscando cartas...</p>
        ) : data.cards.length === 0 && data.lotes.length === 0 ? (
          <p className="text-sm text-ink-muted">
            No hay cartas {porVendedor ? "de este vendedor " : ""}sin envío asignado en ese rango. Probá ampliarlo.
          </p>
        ) : (
          <div className="border border-border rounded-md max-h-72 overflow-y-auto">
            <table className="w-full text-sm">
              <tbody>
                {data.lotes.map((l) => (
                  <tr key={l.purchaseId} className="border-b border-border last:border-0 bg-gold-soft/30">
                    <td className="px-3 py-2 w-8">
                      <input
                        type="checkbox"
                        checked={lotesElegidos.has(l.purchaseId)}
                        onChange={() => toggleLote(l.purchaseId)}
                      />
                    </td>
                    <td className="px-1 py-2">
                      <div>
                        Lote «{l.name}» <span className="text-ink-muted">· {l.cantidad} cartas</span>
                      </div>
                      <div className="text-xs text-ink-muted">
                        Lote sin detalle · {l.cargadas} de {l.cantidad} cargadas
                        {l.noLlegaron > 0 && ` · ${l.noLlegaron} no llegaron`}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-xs text-ink-muted md:whitespace-nowrap">
                      {fechaCorta(l.purchaseDate)} · x{l.cantidad}
                      {deQuien(l.vendedor)}
                    </td>
                  </tr>
                ))}
                {data.cards.map((c) => (
                  <tr key={c.productId} className="border-b border-border last:border-0">
                    <td className="px-3 py-2 w-8">
                      <input
                        type="checkbox"
                        checked={elegidas.has(c.productId)}
                        onChange={() => toggle(c.productId)}
                      />
                    </td>
                    <td className="px-1 py-2">
                      <div>{c.player || c.name}</div>
                      <div className="text-xs text-ink-muted">{detalle(c)}</div>
                    </td>
                    <td className="px-3 py-2 text-xs text-ink-muted md:whitespace-nowrap">
                      {fechaCorta(c.purchaseDate)}
                      {c.quantity > 1 && ` · x${c.quantity}`}
                      {deQuien(c.vendedor)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-sm">
            US$ {montoCorto(totalUsd)} entre <b>{unidades}</b> carta(s) ={" "}
            <b>US$ {usdPorCarta(porCarta)}</b> cada una
            {cartasLotes > 0 && (
              <span className="block text-xs text-ink-muted">
                Incluye {cartasLotes} carta(s) de {lotesSeleccionados.length} lote(s): las que todavía no se cargaron
                reciben su parte al cargarlas.
              </span>
            )}
          </span>
          <div className="flex gap-2">
            <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
              Cancelar
            </button>
            <button
              onClick={guardar}
              disabled={saving || !data}
              className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
            >
              {saving ? "Guardando..." : "Recalcular"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
