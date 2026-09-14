import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import type { StatsResponse } from "../api/types";
import { TopBar } from "../components/TopBar";

const usd = (n: number) => `US$ ${n.toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;
const cny = (n: number) => `¥ ${n.toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;
const CURRENCY_SYMBOL: Record<string, string> = { USD: "US$", ARS: "$", CNY: "¥" };
const money = (currency: string, n: number) =>
  `${CURRENCY_SYMBOL[currency] ?? currency} ${n.toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;

const EXPENSE_LABELS: Record<string, string> = {
  ENVIO_CHINA_ARGENTINA: "Envío China→Argentina",
  ENVIO_DENTRO_CHINA: "Envío dentro de China",
  COURIER: "Courier",
  ADUANA: "Aduana",
  IMPUESTOS: "Impuestos",
  EMBALAJE: "Embalaje",
  COMISIONES: "Comisiones",
  PLATAFORMA: "Plataforma",
  OTROS: "Otros",
  USO_PERSONAL: "Uso personal",
};

const monthLabel = (m: string) => {
  const [y, mm] = m.split("-");
  return new Date(Number(y), Number(mm) - 1, 1).toLocaleDateString("es-AR", { month: "short", year: "2-digit" });
};

export function Estadisticas() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [sport, setSport] = useState("");
  const [sportOptions, setSportOptions] = useState<string[]>([]);
  const [data, setData] = useState<StatsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get<{ sport: string[] }>("/products/facets").then((f) => setSportOptions(f.sport)).catch(() => {});
  }, []);

  useEffect(() => {
    const qs = new URLSearchParams({ month });
    if (sport) qs.set("sport", sport);
    api
      .get<StatsResponse>(`/stats?${qs.toString()}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [month, sport]);

  const chartMax = useMemo(() => {
    if (!data) return 1;
    const vals = data.series.flatMap((s) => [s.ventasUsd, s.gastosUsd, Math.abs(s.gananciaNetaUsd)]);
    return Math.max(1, ...vals);
  }, [data]);

  const inputCls =
    "border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gold/40";

  return (
    <div>
      <TopBar title="Estadísticas" subtitle="Ganancia y gastos por mes" />

      {error && (
        <div className="bg-negative-soft text-negative text-sm rounded-md px-4 py-3 mb-4">
          No se pudo conectar con la API ({error}). Verificá que el backend esté corriendo en el puerto 4000.
        </div>
      )}

      {/* ---------- Filtros ---------- */}
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <label className="text-sm text-ink-muted">Mes</label>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={inputCls} />
        <label className="text-sm text-ink-muted ml-2">Categoría</label>
        <select value={sport} onChange={(e) => setSport(e.target.value)} className={inputCls}>
          <option value="">Todas</option>
          {sportOptions.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {sport && (
          <button onClick={() => setSport("")} className="text-xs text-ink-muted hover:text-ink underline">
            limpiar
          </button>
        )}
      </div>

      {data && (
        <>
          {/* ---------- Por cobrar (running total, ventas pendientes) ---------- */}
          <div className="bg-gold-soft/40 border border-gold-soft rounded-lg px-5 py-4 mb-6 flex flex-wrap items-center gap-x-6 gap-y-1">
            <div>
              <p className="text-sm text-gold-dark">Por cobrar (ventas pendientes de pago)</p>
              <p className="text-2xl font-semibold text-gold-dark mt-1">
                {data.porCobrar.count === 0
                  ? "—"
                  : data.porCobrar.byCurrency.map((c) => money(c.currency, c.total)).join("  ·  ")}
              </p>
            </div>
            <span className="text-sm text-ink-muted">
              {data.porCobrar.count === 0
                ? "No tenés cartas vendidas esperando pago."
                : `${data.porCobrar.count} carta(s) vendida(s) esperando pago`}
            </span>
          </div>

          {/* ---------- Tarjetas del mes ---------- */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 mb-6">
            <Metric label="Compras" value={usd(data.mes.comprasUsd)} sub={cny(data.mes.comprasCny)} />
            <Metric label="Ventas" value={usd(data.mes.ventasUsd)} tone="positive" />
            <Metric label="Gastos" value={usd(data.mes.gastosUsd)} sub={`Envíos: ${usd(data.mes.enviosUsd)}`} tone="negative" />
            <Metric label="Ganancia de ventas" value={usd(data.mes.gananciaUsd)} sub="Venta − costo real" tone={data.mes.gananciaUsd >= 0 ? "positive" : "negative"} />
            <Metric
              label="Ganancia neta"
              value={usd(data.mes.gananciaNetaUsd)}
              sub="Ganancia − gastos"
              tone={data.mes.gananciaNetaUsd >= 0 ? "positive" : "negative"}
            />
          </div>

          {/* ---------- Gráfico mensual ---------- */}
          <div className="bg-surface border border-border rounded-lg p-5 mb-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-medium">Por mes {sport ? `· ${sport}` : ""}</h3>
              <div className="flex items-center gap-4 text-xs text-ink-muted">
                <Legend color="var(--color-positive)" label="Ventas" />
                <Legend color="var(--color-gold)" label="Gastos" />
                <Legend color="var(--color-ink)" label="Ganancia neta" />
              </div>
            </div>
            <div className="flex items-end gap-2 h-48 overflow-x-auto">
              {data.series.map((s) => {
                const isSel = s.month === month;
                return (
                  <button
                    key={s.month}
                    onClick={() => setMonth(s.month)}
                    className={`flex-1 min-w-[42px] flex flex-col items-center justify-end h-full group ${isSel ? "" : "opacity-90"}`}
                    title={`${monthLabel(s.month)}\nVentas: ${usd(s.ventasUsd)}\nGastos: ${usd(s.gastosUsd)}\nGanancia neta: ${usd(s.gananciaNetaUsd)}`}
                  >
                    <div className="flex items-end justify-center gap-0.5 h-full w-full">
                      <Bar heightPct={(s.ventasUsd / chartMax) * 100} color="var(--color-positive)" />
                      <Bar heightPct={(s.gastosUsd / chartMax) * 100} color="var(--color-gold)" />
                      <Bar
                        heightPct={(Math.abs(s.gananciaNetaUsd) / chartMax) * 100}
                        color={s.gananciaNetaUsd >= 0 ? "var(--color-ink)" : "var(--color-negative)"}
                      />
                    </div>
                    <span className={`mt-1.5 text-[10px] ${isSel ? "text-ink font-semibold" : "text-ink-muted"}`}>
                      {monthLabel(s.month)}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-ink-muted mt-3">Tocá un mes para verlo en detalle arriba.</p>
          </div>

          {/* ---------- Desgloses ---------- */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Por categoría */}
            <div className="bg-surface border border-border rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-border font-medium text-sm">
                Por categoría · {monthLabel(month)}
              </div>
              <table className="w-full text-sm">
                <thead className="bg-paper text-left text-ink-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium">Categoría</th>
                    <th className="px-4 py-2 font-medium text-right">Compras</th>
                    <th className="px-4 py-2 font-medium text-right">Ventas</th>
                    <th className="px-4 py-2 font-medium text-right">Ganancia</th>
                  </tr>
                </thead>
                <tbody>
                  {data.porCategoria.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-5 text-center text-ink-muted">
                        Sin movimientos este mes.
                      </td>
                    </tr>
                  )}
                  {data.porCategoria.map((c) => (
                    <tr key={c.sport} className="border-t border-border">
                      <td className="px-4 py-2">
                        {c.sport}
                        <span className="text-xs text-ink-muted"> · {c.unidadesCompradas} compradas / {c.unidadesVendidas} vendidas</span>
                      </td>
                      <td className="px-4 py-2 text-right">{usd(c.comprasUsd)}</td>
                      <td className="px-4 py-2 text-right">{usd(c.ventasUsd)}</td>
                      <td className={`px-4 py-2 text-right ${c.gananciaUsd >= 0 ? "text-positive" : "text-negative"}`}>
                        {usd(c.gananciaUsd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Gastos por tipo */}
            <div className="bg-surface border border-border rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-border font-medium text-sm">
                Gastos por tipo · {monthLabel(month)}
              </div>
              <table className="w-full text-sm">
                <thead className="bg-paper text-left text-ink-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium">Tipo</th>
                    <th className="px-4 py-2 font-medium text-right">CNY</th>
                    <th className="px-4 py-2 font-medium text-right">USD</th>
                  </tr>
                </thead>
                <tbody>
                  {data.gastosPorCategoria.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-4 py-5 text-center text-ink-muted">
                        Sin gastos este mes.
                      </td>
                    </tr>
                  )}
                  {data.gastosPorCategoria.map((g) => (
                    <tr key={g.category} className="border-t border-border">
                      <td className="px-4 py-2">{EXPENSE_LABELS[g.category] ?? g.category}</td>
                      <td className="px-4 py-2 text-right">{g.cny ? cny(g.cny) : "—"}</td>
                      <td className="px-4 py-2 text-right">{usd(g.usd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Metric({ label, value, sub, tone = "default" }: { label: string; value: string; sub?: string; tone?: "default" | "positive" | "negative" }) {
  const toneCls = tone === "positive" ? "text-positive" : tone === "negative" ? "text-negative" : "text-ink";
  return (
    <div className="bg-surface border border-border rounded-lg px-5 py-4">
      <p className="text-sm text-ink-muted">{label}</p>
      <p className={`text-2xl font-semibold mt-1.5 ${toneCls}`}>{value}</p>
      {sub && <p className="text-xs text-ink-muted mt-1">{sub}</p>}
    </div>
  );
}

function Bar({ heightPct, color }: { heightPct: number; color: string }) {
  return (
    <div
      className="w-2.5 rounded-t transition-all"
      style={{ height: `${Math.max(heightPct, 1)}%`, backgroundColor: color }}
    />
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}
