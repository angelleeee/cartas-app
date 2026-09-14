import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import type { Currency } from "../api/types";
import { TopBar } from "../components/TopBar";

interface ExpenseRow {
  id: string;
  category: string;
  description: string | null;
  amount: number;
  currency: Currency;
  amountUsd: number;
  date: string;
  isPersonal: boolean;
}

const CATEGORIES = [
  "ENVIO_CHINA_ARGENTINA",
  "ENVIO_DENTRO_CHINA",
  "COURIER",
  "ADUANA",
  "IMPUESTOS",
  "EMBALAJE",
  "COMISIONES",
  "PLATAFORMA",
  "OTROS",
  "USO_PERSONAL",
];

const CURRENCY_SYMBOL: Record<Currency, string> = { CNY: "¥", USD: "US$", ARS: "$" };

const EMPTY = {
  category: "OTROS",
  description: "",
  amount: "",
  currency: "CNY" as Currency,
  unitsPerUsd: "",
  isPersonal: false,
};

export function Gastos() {
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);

  function load() {
    api.get<ExpenseRow[]>("/expenses").then(setExpenses);
  }
  useEffect(() => {
    load();
    api.get<{ unitsPerUsd: number }>("/exchange-rate?from=CNY").then((r) =>
      setForm((f) => ({ ...f, unitsPerUsd: String(r.unitsPerUsd) }))
    );
  }, []);

  const patch = (p: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...p }));

  const usdPreview = useMemo(() => {
    const amount = Number(form.amount);
    if (!amount) return null;
    if (form.currency === "USD") return amount;
    const units = Number(form.unitsPerUsd);
    return units > 0 ? amount / units : null;
  }, [form.amount, form.currency, form.unitsPerUsd]);

  async function eliminar(e: ExpenseRow) {
    setError(null);
    if (!confirm("¿Eliminar este gasto?")) return;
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
    if (!form.amount) return setError("Cargá el monto.");
    const units = Number(form.unitsPerUsd);
    if (form.currency !== "USD" && (!units || units <= 0))
      return setError("Cargá la tasa de cambio (ej: 6.7).");

    const exchangeRate = form.currency === "USD" ? 1 : 1 / units;
    await api.post("/expenses", {
      category: form.isPersonal ? "USO_PERSONAL" : form.category,
      description: form.description,
      amount: Number(form.amount),
      currency: form.currency,
      exchangeRate,
      date: new Date().toISOString(),
      isPersonal: form.isPersonal,
    });
    setForm((f) => ({ ...EMPTY, unitsPerUsd: f.unitsPerUsd }));
    load();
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
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c.replace(/_/g, " ")}
              </option>
            ))}
          </select>
          <input
            placeholder="Descripción"
            value={form.description}
            onChange={(e) => patch({ description: e.target.value })}
            className={`${inputCls} md:col-span-3`}
          />
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 items-center">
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
          <div className="flex items-center gap-1">
            <span className="text-xs text-ink-muted whitespace-nowrap">1 USD =</span>
            <input
              type="number"
              step="0.0001"
              value={form.unitsPerUsd}
              onChange={(e) => patch({ unitsPerUsd: e.target.value })}
              className={`${inputCls} w-full`}
              title="Cuántos CNY equivalen a 1 USD"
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

        <div className="flex items-center gap-3">
          <button className="bg-ink text-white rounded-md px-5 py-2 text-sm font-medium hover:bg-ink-soft">
            Registrar gasto
          </button>
          {error && <span className="text-negative text-sm">{error}</span>}
        </div>
      </form>

      <div className="bg-surface border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Fecha</th>
              <th className="px-4 py-2.5 font-medium">Categoría</th>
              <th className="px-4 py-2.5 font-medium">Descripción</th>
              <th className="px-4 py-2.5 font-medium">Monto</th>
              <th className="px-4 py-2.5 font-medium text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {expenses.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-ink-muted">
                  Todavía no registraste gastos.
                </td>
              </tr>
            )}
            {expenses.map((e) => (
              <tr key={e.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2.5">{new Date(e.date).toLocaleDateString("es-AR")}</td>
                <td className="px-4 py-2.5">
                  {e.category.replace(/_/g, " ")}
                  {e.isPersonal && <span className="ml-2 text-xs text-ink-muted">(personal)</span>}
                </td>
                <td className="px-4 py-2.5 text-ink-muted">{e.description ?? "—"}</td>
                <td className="px-4 py-2.5">
                  {CURRENCY_SYMBOL[e.currency]} {Number(e.amount).toFixed(2)}
                  {e.currency !== "USD" && <span className="text-ink-muted"> · ≈ US$ {Number(e.amountUsd).toFixed(2)}</span>}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <button onClick={() => eliminar(e)} className="text-ink-muted hover:text-negative" title="Eliminar gasto">
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
