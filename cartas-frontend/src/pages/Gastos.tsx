import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Currency } from "../api/types";
import { TopBar } from "../components/TopBar";

interface ExpenseRow {
  id: string;
  category: string;
  description: string | null;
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

const EMPTY = {
  category: "OTROS",
  description: "",
  amount: "",
  currency: "USD" as Currency,
  isPersonal: false,
};

export function Gastos() {
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [form, setForm] = useState(EMPTY);

  function load() {
    api.get<ExpenseRow[]>("/expenses").then(setExpenses);
  }
  useEffect(load, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.amount) return;
    await api.post("/expenses", {
      category: form.isPersonal ? "USO_PERSONAL" : form.category,
      description: form.description,
      amount: Number(form.amount),
      currency: form.currency,
      exchangeRate: 1,
      date: new Date().toISOString(),
      isPersonal: form.isPersonal,
    });
    setForm(EMPTY);
    load();
  }

  const totalNegocio = expenses.filter((e) => !e.isPersonal).reduce((a, e) => a + Number(e.amountUsd), 0);

  return (
    <div>
      <TopBar title="Gastos" subtitle={`Gastos del negocio: US$ ${totalNegocio.toFixed(2)}`} />

      <form onSubmit={submit} className="bg-surface border border-border rounded-lg p-4 mb-6 grid grid-cols-6 gap-3">
        <select
          value={form.category}
          onChange={(e) => setForm({ ...form, category: e.target.value })}
          disabled={form.isPersonal}
          className="border border-border rounded-md px-3 py-2 text-sm disabled:opacity-50"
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
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          className="col-span-2 border border-border rounded-md px-3 py-2 text-sm"
        />
        <input
          type="number"
          step="0.01"
          placeholder="Monto"
          value={form.amount}
          onChange={(e) => setForm({ ...form, amount: e.target.value })}
          className="border border-border rounded-md px-3 py-2 text-sm"
        />
        <select
          value={form.currency}
          onChange={(e) => setForm({ ...form, currency: e.target.value as Currency })}
          className="border border-border rounded-md px-3 py-2 text-sm"
        >
          <option value="USD">USD</option>
          <option value="ARS">ARS</option>
          <option value="CNY">CNY</option>
        </select>
        <label className="flex items-center gap-2 text-sm text-ink-muted">
          <input
            type="checkbox"
            checked={form.isPersonal}
            onChange={(e) => setForm({ ...form, isPersonal: e.target.checked })}
          />
          Uso personal
        </label>
        <button className="col-span-6 bg-ink text-white rounded-md px-4 py-2 text-sm font-medium hover:bg-ink-soft">
          Registrar gasto
        </button>
      </form>

      <div className="bg-surface border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Fecha</th>
              <th className="px-4 py-2.5 font-medium">Categoría</th>
              <th className="px-4 py-2.5 font-medium">Descripción</th>
              <th className="px-4 py-2.5 font-medium">Monto</th>
            </tr>
          </thead>
          <tbody>
            {expenses.map((e) => (
              <tr key={e.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2.5">{new Date(e.date).toLocaleDateString("es-AR")}</td>
                <td className="px-4 py-2.5">
                  {e.category.replace(/_/g, " ")}
                  {e.isPersonal && <span className="ml-2 text-xs text-ink-muted">(personal)</span>}
                </td>
                <td className="px-4 py-2.5 text-ink-muted">{e.description ?? "—"}</td>
                <td className="px-4 py-2.5">US$ {Number(e.amountUsd).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
