import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import type { Currency, Seller } from "../api/types";
import { TopBar } from "../components/TopBar";
import { Modal } from "../components/Modal";

interface ExpenseRow {
  id: string;
  category: string;
  description: string | null;
  amount: number;
  extras: { id: string; description: string | null; amount: number }[];
  currency: Currency;
  // USD que equivale 1 unidad de la moneda original (ver currency.service).
  exchangeRate: number;
  amountUsd: number;
  date: string;
  isPersonal: boolean;
  seller: { id: string; name: string } | null;
  distributions: { productId: string; assignedCostUsd: number }[];
  // Lotes sin detalle que cubre el envío (cuentan por su cantidad).
  lots: { purchase: { lotName: string | null; lotQuantity: number | null; _count: { items: number } } }[];
}

// Una fila de "gastos adicionales" del envío: descripción + monto.
interface ExtraDraft {
  uid: number;
  description: string;
  amount: string;
}

let nextExtraUid = 1;
const newExtra = (): ExtraDraft => ({ uid: nextExtraUid++, description: "", amount: "" });

// Los 4 tipos de gasto que se pueden elegir. Es una lista cerrada.
const TIPOS = [
  { value: "CARDHOBBY", label: "Card Hobby (envío de compras)" },
  { value: "ENVIO_MARITIMO", label: "Envío marítimo" },
  { value: "ENVIO_DEPOSITO_COURIER", label: "Envío de depósito a courier" },
  { value: "PAGINA_AMARILLA", label: "Página amarilla" },
] as const;

// Solo estos dos admiten gastos adicionales además del costo del envío.
const CON_GASTOS_ADICIONALES = ["ENVIO_MARITIMO", "ENVIO_DEPOSITO_COURIER"];

const tipoLabel = (c: string) =>
  TIPOS.find((t) => t.value === c)?.label ??
  (c === "USO_PERSONAL" ? "Uso personal" : c.replace(/_/g, " "));

const CURRENCY_SYMBOL: Record<Currency, string> = { CNY: "¥", USD: "US$", ARS: "$" };

const EMPTY = {
  category: "CARDHOBBY" as string,
  // Solo para gastos de Card Hobby: a qué vendedor corresponden.
  sellerId: "",
  description: "",
  amount: "",
  currency: "CNY" as Currency,
  unitsPerUsd: "",
  isPersonal: false,
};

export function Gastos() {
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [extras, setExtras] = useState<ExtraDraft[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [recalcular, setRecalcular] = useState<ExpenseRow | null>(null);
  const [editar, setEditar] = useState<ExpenseRow | null>(null);

  function load() {
    api
      .get<ExpenseRow[]>("/expenses")
      .then(setExpenses)
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudieron cargar los gastos."));
  }
  useEffect(() => {
    load();
    api.get<Seller[]>("/sellers").then(setSellers).catch(() => undefined);
    api
      .get<{ unitsPerUsd: number }>("/exchange-rate?from=CNY")
      .then((r) => setForm((f) => ({ ...f, unitsPerUsd: String(r.unitsPerUsd) })))
      .catch(() => undefined);
  }, []);

  const patch = (p: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...p }));
  const avisar = (msg: string) => {
    setFlash(msg);
    setTimeout(() => setFlash(null), 3000);
  };

  const mostrarVendedor = !form.isPersonal && form.category === "CARDHOBBY";
  const mostrarAdicionales = !form.isPersonal && CON_GASTOS_ADICIONALES.includes(form.category);

  const totalAdicionales = useMemo(
    () => (mostrarAdicionales ? extras.reduce((acc, e) => acc + (Number(e.amount) || 0), 0) : 0),
    [extras, mostrarAdicionales]
  );

  const usdPreview = useMemo(() => {
    const total = Number(form.amount || 0) + totalAdicionales;
    if (!total) return null;
    if (form.currency === "USD") return total;
    const units = Number(form.unitsPerUsd);
    return units > 0 ? total / units : null;
  }, [form.amount, totalAdicionales, form.currency, form.unitsPerUsd]);

  const patchExtra = (uid: number, p: Partial<Omit<ExtraDraft, "uid">>) =>
    setExtras((xs) => xs.map((x) => (x.uid === uid ? { ...x, ...p } : x)));

  async function eliminar(e: ExpenseRow) {
    setError(null);
    if (!confirm("¿Eliminar este gasto? Si estaba repartido entre cartas, ese costo se les quita.")) return;
    try {
      await api.del(`/expenses/${e.id}`);
      load();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (mostrarVendedor && !form.sellerId) return setError("Elegí el vendedor de Card Hobby.");
    if (!form.amount) return setError("Cargá el monto.");
    const units = Number(form.unitsPerUsd);
    if (form.currency !== "USD" && (!units || units <= 0))
      return setError("Cargá la tasa de cambio (ej: 6.7).");

    const exchangeRate = form.currency === "USD" ? 1 : 1 / units;
    try {
      await api.post("/expenses", {
        category: form.isPersonal ? "USO_PERSONAL" : form.category,
        sellerId: mostrarVendedor ? form.sellerId : undefined,
        description: form.description,
        amount: Number(form.amount),
        extras: mostrarAdicionales
          ? extras
              .filter((e) => Number(e.amount) > 0)
              .map((e) => ({ description: e.description, amount: Number(e.amount) }))
          : undefined,
        currency: form.currency,
        exchangeRate,
        date: new Date().toISOString().slice(0, 10),
        isPersonal: form.isPersonal,
      });
      // Se conservan tipo y vendedor para cargar varios gastos seguidos.
      setForm((f) => ({ ...EMPTY, category: f.category, sellerId: f.sellerId, unitsPerUsd: f.unitsPerUsd }));
      setExtras([]);
      load();
    } catch (err: any) {
      setError(err.message);
    }
  }

  const totalNegocio = expenses.filter((e) => !e.isPersonal).reduce((a, e) => a + Number(e.amountUsd), 0);
  const inputCls =
    "border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gold/40";

  return (
    <div>
      <TopBar title="Gastos" subtitle={`Gastos del negocio: US$ ${totalNegocio.toFixed(2)}`} />

      <form onSubmit={submit} className="bg-surface border border-border rounded-lg p-4 mb-6 space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <select
            value={form.category}
            onChange={(e) => patch({ category: e.target.value })}
            disabled={form.isPersonal}
            className={`${inputCls} disabled:opacity-50`}
          >
            {TIPOS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
          {mostrarVendedor && (
            <select value={form.sellerId} onChange={(e) => patch({ sellerId: e.target.value })} className={inputCls}>
              <option value="">Vendedor...</option>
              {sellers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          <input
            placeholder="Descripción"
            value={form.description}
            onChange={(e) => patch({ description: e.target.value })}
            className={`${inputCls} ${mostrarVendedor ? "md:col-span-2" : "md:col-span-3"}`}
          />
        </div>

        <div className="grid grid-cols-2 md:grid-cols-6 gap-3 items-center">
          <input
            type="number"
            step="0.01"
            placeholder={`Monto (${CURRENCY_SYMBOL[form.currency]})`}
            value={form.amount}
            onChange={(e) => patch({ amount: e.target.value })}
            className={inputCls}
          />
          <select value={form.currency} onChange={(e) => patch({ currency: e.target.value as Currency })} className={inputCls}>
            <option value="CNY">CNY (¥)</option>
            <option value="USD">USD</option>
            <option value="ARS">ARS</option>
          </select>
          <div className="col-span-2 md:col-span-1 flex items-center gap-1">
            <span className="text-xs text-ink-muted whitespace-nowrap">1 USD =</span>
            <input
              type="number"
              step="0.0001"
              value={form.unitsPerUsd}
              onChange={(e) => patch({ unitsPerUsd: e.target.value })}
              className={`${inputCls} w-full`}
              title={`Cuántos ${form.currency} equivalen a 1 USD`}
              disabled={form.currency === "USD"}
            />
            <span className="text-xs text-ink-muted">{form.currency}</span>
          </div>
          <label className="flex items-center gap-2 text-sm text-ink-muted">
            <input type="checkbox" checked={form.isPersonal} onChange={(e) => patch({ isPersonal: e.target.checked })} />
            Uso personal
          </label>
          <div className="text-sm text-ink-muted text-right">
            {usdPreview != null && <span>≈ US$ {usdPreview.toFixed(2)}</span>}
          </div>
        </div>

        {mostrarAdicionales && (
          <div className="border-t border-border pt-3 space-y-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-sm font-medium">Gastos adicionales</span>
              <span className="text-xs text-ink-muted">
                Cada uno con su descripción; se suman al monto del envío.
              </span>
              {totalAdicionales > 0 && (
                <span className="text-xs text-ink-muted sm:ml-auto">
                  Subtotal: {CURRENCY_SYMBOL[form.currency]} {totalAdicionales.toFixed(2)}
                </span>
              )}
            </div>

            {extras.map((x) => (
              <div key={x.uid} className="grid grid-cols-2 md:grid-cols-6 gap-3 items-center">
                <input
                  placeholder="Descripción (ej: aduana)"
                  value={x.description}
                  onChange={(e) => patchExtra(x.uid, { description: e.target.value })}
                  className={`${inputCls} col-span-2 md:col-span-3`}
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder={`Monto (${CURRENCY_SYMBOL[form.currency]})`}
                  value={x.amount}
                  onChange={(e) => patchExtra(x.uid, { amount: e.target.value })}
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() => setExtras((xs) => xs.filter((o) => o.uid !== x.uid))}
                  className="text-ink-muted hover:text-negative text-sm justify-self-start px-2"
                  title="Quitar este gasto adicional"
                >
                  ✕
                </button>
              </div>
            ))}

            <button
              type="button"
              onClick={() => setExtras((xs) => [...xs, newExtra()])}
              className="text-xs text-gold-dark hover:underline"
            >
              + Agregar gasto adicional
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button className="bg-ink text-white rounded-md px-5 py-2 text-sm font-medium hover:bg-ink-soft">
            Registrar gasto
          </button>
          {flash && <span className="text-positive text-sm">✓ {flash}</span>}
          {error && <span className="text-negative text-sm">{error}</span>}
        </div>
      </form>

      <div className="bg-surface border border-border rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Fecha</th>
              <th className="px-4 py-2.5 font-medium">Tipo</th>
              <th className="px-4 py-2.5 font-medium">Descripción</th>
              <th className="px-4 py-2.5 font-medium">Monto</th>
              <th className="px-4 py-2.5 font-medium">Reparto</th>
              <th className="px-4 py-2.5 font-medium text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {expenses.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-ink-muted">
                  Todavía no registraste gastos.
                </td>
              </tr>
            )}
            {expenses.map((e) => (
              <tr key={e.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2.5 whitespace-nowrap">{new Date(e.date).toLocaleDateString("es-AR", { timeZone: "UTC" })}</td>
                <td className="px-4 py-2.5">
                  {tipoLabel(e.category)}
                  {e.isPersonal && <span className="ml-2 text-xs text-ink-muted">(personal)</span>}
                  {e.seller && <div className="text-xs text-ink-muted">{e.seller.name}</div>}
                </td>
                <td className="px-4 py-2.5 text-ink-muted">
                  <div>{e.description ?? "—"}</div>
                  {e.extras.length > 0 && (
                    <ul className="text-xs mt-0.5">
                      {e.extras.map((x) => (
                        <li key={x.id}>
                          + {x.description ?? "adicional"}: {CURRENCY_SYMBOL[e.currency]}{" "}
                          {Number(x.amount).toFixed(2)}
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap">
                  {CURRENCY_SYMBOL[e.currency]} {Number(e.amount).toFixed(2)}
                  {e.extras.length > 0 && (
                    <span className="text-ink-muted">
                      {" "}
                      + {e.extras.reduce((a, x) => a + Number(x.amount), 0).toFixed(2)}
                    </span>
                  )}
                  {e.currency !== "USD" && (
                    <div className="text-xs text-ink-muted">≈ US$ {Number(e.amountUsd).toFixed(2)}</div>
                  )}
                </td>
                <td className="px-4 py-2.5 text-ink-muted">
                  {e.category !== "CARDHOBBY" ? "—" : <Reparto expense={e} />}
                </td>
                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                  <div className="flex items-center justify-end gap-1.5">
                    {e.category === "CARDHOBBY" && (
                      <button
                        onClick={() => setRecalcular(e)}
                        className="text-xs border border-border rounded-md px-2 py-1 text-ink-muted hover:text-ink"
                        title="Elegir entre qué cartas se reparte este envío"
                      >
                        Recalcular
                      </button>
                    )}
                    <button
                      onClick={() => setEditar(e)}
                      className="text-ink-muted hover:text-ink px-1"
                      title="Editar monto, descripción o fecha"
                    >
                      ✎
                    </button>
                    <button
                      onClick={() => eliminar(e)}
                      className="text-ink-muted hover:text-negative px-1"
                      title="Eliminar gasto"
                    >
                      ✕
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editar && (
        <EditarGastoModal
          expense={editar}
          onClose={() => setEditar(null)}
          onDone={(msg) => {
            setEditar(null);
            load();
            avisar(msg);
          }}
        />
      )}

      {recalcular && (
        <RecalcularModal
          expenseId={recalcular.id}
          onClose={() => setRecalcular(null)}
          onDone={(msg) => {
            setRecalcular(null);
            load();
            avisar(msg);
          }}
        />
      )}
    </div>
  );
}

const modalInputCls =
  "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";

/**
 * Corregir un gasto ya cargado. Se edita lo que suele salir mal al tipear
 * (monto, descripción, fecha y los adicionales del envío); la moneda y la
 * tasa quedan fijas, porque cambiarlas es rehacer el gasto.
 */
function EditarGastoModal({
  expense,
  onClose,
  onDone,
}: {
  expense: ExpenseRow;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [amount, setAmount] = useState(String(Number(expense.amount)));
  const [description, setDescription] = useState(expense.description ?? "");
  const [date, setDate] = useState(expense.date.slice(0, 10));
  const [extras, setExtras] = useState<ExtraDraft[]>(() =>
    expense.extras.map((x) => ({ uid: nextExtraUid++, description: x.description ?? "", amount: String(Number(x.amount)) }))
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const sym = CURRENCY_SYMBOL[expense.currency];
  const conAdicionales = CON_GASTOS_ADICIONALES.includes(expense.category);
  // Se avisa antes de guardar: cambiar el monto mueve el envío de cada carta.
  const repartido = expense.category === "CARDHOBBY" && expense.distributions.length + (expense.lots?.length ?? 0) > 0;

  const totalAdicionales = conAdicionales ? extras.reduce((a, e) => a + (Number(e.amount) || 0), 0) : 0;
  const total = (Number(amount) || 0) + totalAdicionales;
  const totalUsd = expense.currency === "USD" ? total : total * Number(expense.exchangeRate);

  const patchExtra = (uid: number, p: Partial<Omit<ExtraDraft, "uid">>) =>
    setExtras((xs) => xs.map((x) => (x.uid === uid ? { ...x, ...p } : x)));

  async function guardar() {
    setErr(null);
    if (!(Number(amount) > 0)) return setErr("El monto tiene que ser mayor a 0.");
    setSaving(true);
    try {
      await api.put(`/expenses/${expense.id}`, {
        amount: Number(amount),
        description,
        date,
        extras: conAdicionales
          ? extras.filter((e) => Number(e.amount) > 0).map((e) => ({ description: e.description, amount: Number(e.amount) }))
          : undefined,
      });
      onDone(repartido ? "Gasto actualizado y envío repartido de nuevo" : "Gasto actualizado");
    } catch (e: any) {
      setErr(e.message);
      setSaving(false);
    }
  }

  return (
    <Modal title="Editar gasto" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          {tipoLabel(expense.category)}
          {expense.seller && ` · ${expense.seller.name}`}
        </p>

        <label className="block text-sm">
          <span className="text-ink-muted">Monto ({sym})</span>
          <input
            type="number"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={`${modalInputCls} mt-1`}
          />
        </label>

        <label className="block text-sm">
          <span className="text-ink-muted">Descripción</span>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descripción (opcional)"
            className={`${modalInputCls} mt-1`}
          />
        </label>

        <label className="block text-sm">
          <span className="text-ink-muted">Fecha</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${modalInputCls} mt-1`} />
        </label>

        {conAdicionales && (
          <div className="space-y-2">
            <span className="text-sm text-ink-muted">Gastos adicionales</span>
            {extras.map((x) => (
              <div key={x.uid} className="flex gap-2">
                <input
                  placeholder="Descripción"
                  value={x.description}
                  onChange={(e) => patchExtra(x.uid, { description: e.target.value })}
                  className={`${modalInputCls} flex-1`}
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder={sym}
                  value={x.amount}
                  onChange={(e) => patchExtra(x.uid, { amount: e.target.value })}
                  className={`${modalInputCls} w-28`}
                />
                <button
                  type="button"
                  onClick={() => setExtras((xs) => xs.filter((y) => y.uid !== x.uid))}
                  className="text-ink-muted hover:text-negative px-1"
                  title="Quitar"
                >
                  ✕
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setExtras((xs) => [...xs, newExtra()])}
              className="text-xs text-gold-dark hover:underline"
            >
              + Agregar gasto adicional
            </button>
          </div>
        )}

        <p className="text-sm text-ink-muted">
          Total: {sym} {total.toFixed(2)}
          {expense.currency !== "USD" && ` · ≈ US$ ${totalUsd.toFixed(2)}`}
        </p>

        {repartido && (
          <p className="text-xs text-gold-dark">
            Este envío está repartido entre {expense.distributions.length} carta(s): al guardar se vuelve a repartir
            con el monto nuevo, sobre las mismas cartas.
          </p>
        )}

        {err && <p className="text-negative text-sm">{err}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
            Cancelar
          </button>
          <button
            onClick={guardar}
            disabled={saving}
            className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
          >
            {saving ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Cómo quedó repartido un envío de Card Hobby. Si se borró alguna de las
 * cartas que cubría, lo repartido deja de cubrir el gasto: se avisa en vez de
 * mostrar un promedio que no es real.
 */
// Montos por carta: con muchas cartas quedan en centavos, así que se muestran
// con más decimales para no redondear a 0.01.
const usdPorCarta = (n: number) => n.toFixed(n > 0 && n < 0.1 ? 4 : 2);

function Reparto({ expense }: { expense: ExpenseRow }) {
  const lots = expense.lots ?? [];
  if (expense.distributions.length === 0 && lots.length === 0) return <span className="text-gold-dark">sin repartir</span>;

  // Cartas de lotes que todavía no se cargaron: su parte queda reservada.
  const pendientes = lots.reduce(
    (a, l) => a + Math.max((l.purchase.lotQuantity ?? 0) - l.purchase._count.items, 0),
    0
  );
  const cartas = expense.distributions.length + pendientes;
  const porCarta = cartas > 0 ? Number(expense.amountUsd) / cartas : 0;
  const repartido = expense.distributions.reduce((a, d) => a + Number(d.assignedCostUsd), 0);
  const falta = Number(expense.amountUsd) - repartido - pendientes * porCarta;

  return (
    <>
      {cartas} carta(s)
      <div className="text-xs">US$ {usdPorCarta(porCarta)} c/u</div>
      {lots.map((l, i) => (
        <div key={i} className="text-xs">
          Lote «{l.purchase.lotName || "sin nombre"}» · {l.purchase._count.items}/{l.purchase.lotQuantity ?? "?"} cargadas
        </div>
      ))}
      {falta > 0.01 && (
        <div className="text-xs text-gold-dark">
          US$ {falta.toFixed(2)} sin repartir · recalculá
        </div>
      )}
    </>
  );
}

interface Candidato {
  productId: string;
  name: string;
  player: string | null;
  sport: string | null;
  set: string | null;
  insertName: string | null;
  parallel: string | null;
  quantity: number;
  purchaseDate: string;
  unitPriceUsd: number;
  // Ya tiene el envío de otro gasto: no se puede incluir (se sumaría dos veces).
  otroEnvio: { id: string; date: string; amount: number; currency: Currency } | null;
  incluida: boolean;
}

interface CandidatosResponse {
  expense: {
    id: string;
    date: string;
    amount: number;
    currency: Currency;
    amountUsd: number;
    seller: { id: string; name: string } | null;
  };
  rango: { days: number; desde: string; hasta: string; opciones: number[] };
  cards: Candidato[];
  // Lotes sin detalle del rango: se eligen enteros y cuentan por su cantidad
  // comprada, aunque todavía no tengan cartas cargadas.
  lotes: LoteCandidato[];
}

interface LoteCandidato {
  purchaseId: string;
  name: string;
  purchaseDate: string;
  cantidad: number;
  cargadas: number;
  noLlegaron: number;
  otroEnvio: { id: string; date: string; amount: number; currency: Currency } | null;
  incluido: boolean;
}

const RANGO_LABEL: Record<number, string> = {
  3: "3 días",
  7: "1 semana",
  15: "15 días",
  30: "1 mes",
  60: "2 meses",
};

/**
 * Modal de "Recalcular": muestra las cartas compradas al mismo vendedor dentro
 * de un rango de días (3 por defecto) y reparte el costo del envío entre las
 * que se elijan. Sirve para re-armar el grupo cuando el envío llevó más cartas
 * que las que se habían agrupado al pagarlo.
 */
function RecalcularModal({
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
          for (const c of r.cards) {
            if (c.incluida) next.add(c.productId);
            if (c.otroEnvio) next.delete(c.productId);
          }
          return next;
        });
        setLotesElegidos((prev) => {
          const next = new Set(prev);
          for (const l of r.lotes) {
            if (l.incluido) next.add(l.purchaseId);
            if (l.otroEnvio) next.delete(l.purchaseId);
          }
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

  // Seleccionar todos: las cartas y lotes que se pueden elegir (no los que ya
  // tienen el envío de otro gasto). Si ya están todos, los quita.
  const cartasElegibles = data ? data.cards.filter((c) => !c.otroEnvio) : [];
  const lotesElegibles = data ? data.lotes.filter((l) => !l.otroEnvio) : [];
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

  const detalle = (c: Candidato) => [c.sport, c.set, c.insertName, c.parallel].filter(Boolean).join(" · ") || "—";

  return (
    <Modal title="Recalcular reparto del envío" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          Cartas y lotes comprados a <b>{data?.expense.seller?.name ?? "—"}</b> desde la fecha del gasto hasta los
          días elegidos después. Tildá lo que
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
              {new Date(data.rango.desde).toLocaleDateString("es-AR", { timeZone: "UTC" })} →{" "}
              {new Date(data.rango.hasta).toLocaleDateString("es-AR", { timeZone: "UTC" })}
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
            No hay cartas de este vendedor en ese rango. Probá ampliarlo.
          </p>
        ) : (
          <div className="border border-border rounded-md max-h-72 overflow-y-auto">
            <table className="w-full text-sm">
              <tbody>
                {data.lotes.map((l) => (
                  <tr
                    key={l.purchaseId}
                    className={`border-b border-border last:border-0 bg-gold-soft/30 ${l.otroEnvio ? "opacity-60" : ""}`}
                  >
                    <td className="px-3 py-2 w-8">
                      <input
                        type="checkbox"
                        checked={lotesElegidos.has(l.purchaseId)}
                        disabled={!!l.otroEnvio}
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
                      {l.otroEnvio && (
                        <div className="text-[11px] text-negative">
                          Ya tiene el envío del{" "}
                          {new Date(l.otroEnvio.date).toLocaleDateString("es-AR", { timeZone: "UTC" })} (
                          {l.otroEnvio.currency} {Number(l.otroEnvio.amount).toFixed(2)}): no se suma dos veces
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink-muted whitespace-nowrap">
                      {new Date(l.purchaseDate).toLocaleDateString("es-AR", { timeZone: "UTC" })} · x{l.cantidad}
                    </td>
                  </tr>
                ))}
                {data.cards.map((c) => (
                  <tr
                    key={c.productId}
                    className={`border-b border-border last:border-0 ${c.otroEnvio ? "opacity-60" : ""}`}
                  >
                    <td className="px-3 py-2 w-8">
                      <input
                        type="checkbox"
                        checked={elegidas.has(c.productId)}
                        disabled={!!c.otroEnvio}
                        onChange={() => toggle(c.productId)}
                      />
                    </td>
                    <td className="px-1 py-2">
                      <div>{c.player || c.name}</div>
                      <div className="text-xs text-ink-muted">{detalle(c)}</div>
                      {c.otroEnvio && (
                        <div className="text-[11px] text-negative">
                          Ya tiene el envío del{" "}
                          {new Date(c.otroEnvio.date).toLocaleDateString("es-AR", { timeZone: "UTC" })} (
                          {c.otroEnvio.currency} {Number(c.otroEnvio.amount).toFixed(2)}): no se suma dos veces
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink-muted whitespace-nowrap">
                      {new Date(c.purchaseDate).toLocaleDateString("es-AR", { timeZone: "UTC" })}
                      {c.quantity > 1 && ` · x${c.quantity}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-sm">
            US$ {totalUsd.toFixed(2)} entre <b>{unidades}</b> carta(s) ={" "}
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
