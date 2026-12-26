import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import type { StatsResponse, StatsVista } from "../api/types";
import { TopBar } from "../components/TopBar";
import { montoCorto } from "../format";

const usd = (n: number) => `US$ ${montoCorto(n)}`;
const cny = (n: number) => `¥ ${montoCorto(n)}`;

const monthLabel = (m: string) => {
  const [y, mm] = m.split("-");
  return new Date(Number(y), Number(mm) - 1, 1).toLocaleDateString("es-AR", { month: "short", year: "2-digit" });
};

export function Estadisticas() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [sport, setSport] = useState("");
  const [vista, setVista] = useState<StatsVista>("compra");
  const [sportOptions, setSportOptions] = useState<string[]>([]);
  const [data, setData] = useState<StatsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get<{ sport: string[] }>("/products/facets").then((f) => setSportOptions(f.sport)).catch(() => {});
  }, []);

  useEffect(() => {
    const qs = new URLSearchParams({ month, vista });
    if (sport) qs.set("sport", sport);
    api
      .get<StatsResponse>(`/stats?${qs.toString()}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [month, sport, vista]);

  const chartMax = useMemo(() => {
    if (!data) return 1;
    const vals = data.series.flatMap((s) => [s.ventasUsd, s.gastoTotalUsd, Math.abs(s.gananciaNetaUsd)]);
    return Math.max(1, ...vals);
  }, [data]);

  // En qué mes se cuentan las ventas, según «Contar por».
  const porMes = vista === "compra" ? "por mes de compra" : "por mes de cobro";
  const ventasDe =
    vista === "compra" ? "Ya cobradas, de cartas compradas en este mes" : "Cobradas en este mes";

  const inputCls =
    "border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gold/40";

  return (
    <div>
      <TopBar title="Estadísticas" subtitle={`Ganancia y gastos por mes · ventas ${porMes}`} />

      {error && (
        <div className="bg-negative-soft text-negative text-sm rounded-md px-4 py-3 mb-4">
          No se pudo conectar con la API ({error}). Verificá que el backend esté corriendo en el puerto 4000.
        </div>
      )}

      {/* ---------- Filtros ---------- */}
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <label className="text-sm text-ink-muted">Mes</label>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={inputCls} />
        <label className="text-sm text-ink-muted sm:ml-2">Categoría</label>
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
        <label className="text-sm text-ink-muted sm:ml-2">Contar por</label>
        <select value={vista} onChange={(e) => setVista(e.target.value as StatsVista)} className={inputCls}>
          <option value="compra">Mes de compra</option>
          <option value="caja">Mes de cobro / pago</option>
        </select>
      </div>
      <p className="text-xs text-ink-muted -mt-3 mb-5">
        {vista === "compra"
          ? "Las ventas y los envíos repartidos entre cartas cuentan en el mes en que se compró cada carta. Los envíos grandes, en el mes en que se pagaron."
          : "Cada venta cuenta en el mes en que se cobró y cada gasto en el mes en que se pagó."}
      </p>

      {data && (
        <>
          {/* ---------- Tarjetas del mes ---------- */}
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 md:gap-4 mb-6">
            <Metric label="Compras (sin envíos)" value={usd(data.mes.comprasUsd)} sub={cny(data.mes.comprasCny)} />
            <Metric label={`Ventas ${porMes}`} value={usd(data.mes.ventasUsd)} sub={ventasDe} tone="positive" />
            <Metric
              label="Gastos (con envíos)"
              value={usd(data.mes.gastosUsd)}
              sub={
                data.mes.gastosImputadosUsd > 0
                  ? `Envíos: ${usd(data.mes.enviosUsd)} · ${usd(data.mes.gastosImputadosUsd)} ya en el costo de las cartas`
                  : `Envíos: ${usd(data.mes.enviosUsd)}`
              }
              tone="negative"
            />
            <Metric label="Ganancia de ventas" value={usd(data.mes.gananciaUsd)} sub={`Venta − costo real · ${porMes}`} tone={data.mes.gananciaUsd >= 0 ? "positive" : "negative"} />
            <Metric
              label="Ganancia neta"
              value={usd(data.mes.gananciaNetaUsd)}
              sub={`Ventas ${porMes} − compras y gastos (${usd(data.mes.gastoTotalUsd)})`}
              tone={data.mes.gananciaNetaUsd >= 0 ? "positive" : "negative"}
            />
          </div>

          {/* ---------- Gráfico mensual ---------- */}
          <div className="bg-surface border border-border rounded-lg p-4 md:p-5 mb-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h3 className="font-medium">Por mes {sport ? `· ${sport}` : ""}</h3>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                <Legend color="var(--color-positive)" label={`Ventas ${porMes}`} />
                <Legend color="var(--color-gold)" label="Compras + gastos" />
                <Legend color="var(--color-ink)" label="Ganancia neta" />
              </div>
            </div>
            <div className="flex items-end gap-1 md:gap-2 h-48 overflow-x-auto max-md:overflow-visible">
              {data.series.map((s) => {
                const isSel = s.month === month;
                return (
                  <button
                    key={s.month}
                    onClick={() => setMonth(s.month)}
                    className={`flex-1 min-w-0 md:min-w-[42px] flex flex-col items-center justify-end h-full group ${isSel ? "" : "opacity-90"}`}
                    title={`${monthLabel(s.month)}\nVentas: ${usd(s.ventasUsd)}\nCompras + gastos: ${usd(s.gastoTotalUsd)}\nGanancia neta: ${usd(s.gananciaNetaUsd)}`}
                  >
                    <div className="flex items-end justify-center gap-0.5 h-full min-h-0 w-full">
                      <Bar heightPct={(s.ventasUsd / chartMax) * 100} color="var(--color-positive)" />
                      <Bar heightPct={(s.gastoTotalUsd / chartMax) * 100} color="var(--color-gold)" />
                      <Bar
                        heightPct={(Math.abs(s.gananciaNetaUsd) / chartMax) * 100}
                        color={s.gananciaNetaUsd >= 0 ? "var(--color-ink)" : "var(--color-negative)"}
                      />
                    </div>
                    <span className={`mt-1.5 text-[10px] leading-tight ${isSel ? "text-ink font-semibold" : "text-ink-muted"}`}>
                      {monthLabel(s.month)}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-ink-muted mt-3">Tocá un mes para verlo en detalle arriba.</p>
          </div>

          {/* ---------- Desgloses ---------- */}
          <div>
            {/* Por categoría */}
            <div className="bg-surface border border-border rounded-lg overflow-x-auto">
              <div className="px-4 py-3 border-b border-border font-medium text-sm">
                Por categoría · {monthLabel(month)}
              </div>
              <table className="tabla-tarjetas w-full text-sm">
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
                      <td className="tt-titulo px-4 py-2">
                        {c.sport}
                        <span className="text-xs text-ink-muted"> · {c.unidadesCompradas} compradas / {c.unidadesVendidas} vendidas</span>
                      </td>
                      <td data-label="Compras" className="px-4 py-2 text-right">{usd(c.comprasUsd)}</td>
                      <td data-label="Ventas" className="px-4 py-2 text-right">{usd(c.ventasUsd)}</td>
                      <td data-label="Ganancia" className={`px-4 py-2 text-right ${c.gananciaUsd >= 0 ? "text-positive" : "text-negative"}`}>
                        {usd(c.gananciaUsd)}
                      </td>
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
