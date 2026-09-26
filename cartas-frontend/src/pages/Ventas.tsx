import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import type { Currency, SaleChannel } from "../api/types";
import { TopBar } from "../components/TopBar";
import { montoExacto } from "../format";
import { PayModal } from "../components/PayModal";

interface SaleRow {
  id: string;
  date: string;
  channel: SaleChannel;
  status: string;
  currency: Currency;
  buyerName: string | null;
  buyerContact: string | null;
  customerId: string | null;
  customer: { id: string; name: string; contact: string | null; blocked: boolean } | null;
  items: {
    quantity: number;
    unitPriceOriginal: number;
    unitPriceUsd: number;
    profitUsd: number;
    marginPct: number;
    product: {
      name: string;
      player?: string | null;
      sport?: string | null;
      set?: string | null;
      insertName?: string | null;
      parallel?: string | null;
    };
  }[];
}

const CHANNEL_LABEL: Record<SaleChannel, string> = {
  INSTAGRAM: "Instagram",
  WHATSAPP: "WhatsApp",
  MERCADO_LIBRE: "Mercado Libre",
  PRESENCIAL: "Presencial",
  OTRO: "Otro",
};

// Las ventas se hacen solo en dólares o pesos (el yuan es solo para compras y envíos).
const CURRENCY_SYMBOL: Record<Currency, string> = { CNY: "¥", USD: "US$", ARS: "$" };

const esPendiente = (s: SaleRow) => s.status === "PENDIENTE";

// Monedas que hay que convertir para ver cada precio en USD. La tasa se
// guarda como "cuántas unidades equivalen a 1 USD" (igual que en Compras).
const MONEDAS_CONVERTIBLES = ["ARS"] as const;

export function Ventas() {
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [vista, setVista] = useState<"PENDIENTES" | "CONCRETADAS">("PENDIENTES");
  const [tasas, setTasas] = useState<Partial<Record<Currency, number | null>>>({});
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [payFor, setPayFor] = useState<{ saleId: string; card: string; buyer: string } | null>(null);

  function load() {
    api
      .get<SaleRow[]>("/sales")
      .then(setSales)
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudieron cargar las ventas."));
  }

  useEffect(() => {
    load();
    for (const moneda of MONEDAS_CONVERTIBLES) {
      api
        .get<{ unitsPerUsd: number | null }>(`/exchange-rate?from=${moneda}`)
        .then((r) => setTasas((t) => ({ ...t, [moneda]: r.unitsPerUsd })))
        .catch(() => undefined);
    }
  }, []);

  const avisar = (msg: string) => {
    setFlash(msg);
    setTimeout(() => setFlash(null), 3000);
  };

  const pendientes = useMemo(() => sales.filter(esPendiente), [sales]);
  const concretadas = useMemo(() => sales.filter((s) => !esPendiente(s)), [sales]);

  // Tasa de cada moneda respecto al USD (USD es 1 por definición).
  const tasaDe = (moneda: Currency) => (moneda === "USD" ? 1 : tasas[moneda] ?? null);

  // Monedas distintas de USD que aparecen en las reservas: son las que
  // necesitan tasa para mostrar el equivalente en USD de cada precio.
  const monedasAConvertir = useMemo(
    () => MONEDAS_CONVERTIBLES.filter((m) => pendientes.some((s) => s.currency === m)),
    [pendientes]
  );

  // Total a cobrar: subtotal por moneda (dólares y pesos por separado), sin
  // convertir a USD.
  const totalPorMoneda = useMemo(() => {
    const porMoneda: Partial<Record<Currency, number>> = {};
    for (const s of pendientes) {
      for (const item of s.items) {
        porMoneda[s.currency] =
          (porMoneda[s.currency] ?? 0) + Number(item.unitPriceOriginal) * item.quantity;
      }
    }
    return Object.entries(porMoneda) as [Currency, number][];
  }, [pendientes]);

  async function anular(saleId: string) {
    setError(null);
    if (!confirm("¿Anular esta venta? La carta vuelve a estar disponible.")) return;
    try {
      await api.del(`/sales/${saleId}`);
      load();
      avisar("Venta anulada");
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function bloquear(sale: SaleRow) {
    setError(null);
    const nombre = sale.customer?.name ?? sale.buyerName ?? "este comprador";
    const reservas = pendientes.filter((s) =>
      sale.customerId ? s.customerId === sale.customerId : s.buyerName === sale.buyerName
    ).length;
    const ok = confirm(
      `¿Bloquear a ${nombre}?\n\n` +
        `• Se dan de baja sus ${reservas} carta(s) reservada(s), que vuelven a estar disponibles.\n` +
        `• Sus ventas ya cobradas quedan intactas en el historial.\n` +
        `• No se le va a poder reservar nada nuevo hasta desbloquearlo desde Clientes.`
    );
    if (!ok) return;
    try {
      const r = await api.post<{ name: string; ventasCanceladas: number }>(
        `/sales/${sale.id}/block-buyer`,
        {}
      );
      load();
      avisar(`${r.name} quedó bloqueado · ${r.ventasCanceladas} reserva(s) dada(s) de baja`);
    } catch (err: any) {
      setError(err.message);
    }
  }

  const detalleCarta = (p: SaleRow["items"][number]["product"]) =>
    [p.sport, p.set, p.insertName, p.parallel].filter(Boolean).join(" · ") || "—";
  const nombreCarta = (item: SaleRow["items"][number]) => item.product.player || item.product.name;

  /**
   * Una venta de varias cartas (un lote vendido entero) se muestra en UNA
   * fila: 120 filas iguales con el mismo comprador no dicen nada y tapan el
   * resto. Las sueltas se siguen mostrando una por carta.
   */
  function filasDe(s: SaleRow) {
    if (s.items.length > 1) {
      return [
        {
          key: s.id,
          titulo: `${s.items.length} cartas (vendidas en lote)`,
          detalle: s.items.map(nombreCarta).join(", "),
          acordado: s.items.reduce((a, i) => a + Number(i.unitPriceOriginal) * i.quantity, 0),
          cobradoUsd: s.items.reduce((a, i) => a + Number(i.unitPriceUsd) * i.quantity, 0),
          gananciaUsd: s.items.reduce((a, i) => a + Number(i.profitUsd) * i.quantity, 0),
          acciones: true,
        },
      ];
    }
    return s.items.map((item, i) => ({
      key: `${s.id}-${i}`,
      titulo: nombreCarta(item),
      detalle: detalleCarta(item.product),
      acordado: Number(item.unitPriceOriginal) * item.quantity,
      cobradoUsd: Number(item.unitPriceUsd) * item.quantity,
      gananciaUsd: Number(item.profitUsd) * item.quantity,
      acciones: i === 0,
    }));
  }

  return (
    <div>
      <TopBar title="Ventas" subtitle="Cartas a cobrar y ventas ya concretadas" />

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Tab active={vista === "PENDIENTES"} onClick={() => setVista("PENDIENTES")}>
          A concretar · {pendientes.length}
        </Tab>
        <Tab active={vista === "CONCRETADAS"} onClick={() => setVista("CONCRETADAS")}>
          Concretadas · {concretadas.length}
        </Tab>
        {flash && <span className="text-positive text-sm ml-2">✓ {flash}</span>}
      </div>

      {error && (
        <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          {error}
        </div>
      )}

      {vista === "PENDIENTES" && monedasAConvertir.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mb-3 text-xs text-ink-muted">
          <span>Tasa para ver los precios en USD:</span>
          {monedasAConvertir.map((moneda) => (
            <TasaInput
              key={`${moneda}-${tasas[moneda] ?? ""}`}
              currency={moneda}
              value={tasas[moneda] ?? null}
              onSaved={(v) => {
                setTasas((t) => ({ ...t, [moneda]: v }));
                avisar(`Tasa guardada: 1 USD = ${v} ${moneda}`);
              }}
            />
          ))}
        </div>
      )}

      {vista === "PENDIENTES" ? (
        <div className="bg-surface border border-border rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-paper border-b border-border text-left text-ink-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Carta</th>
                <th className="px-4 py-2.5 font-medium">Comprador</th>
                <th className="px-4 py-2.5 font-medium">Precio acordado</th>
                <th className="px-4 py-2.5 font-medium">Fecha</th>
                <th className="px-4 py-2.5 font-medium text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {pendientes.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-ink-muted">
                    No hay cartas esperando pago.
                  </td>
                </tr>
              )}
              {pendientes.flatMap((s) =>
                filasDe(s).map((f) => (
                  <tr key={f.key} className="border-b border-border last:border-0">
                    <td className="px-4 py-2.5">
                      <div>{f.titulo}</div>
                      <div className="text-xs text-ink-muted truncate max-w-md" title={f.detalle}>
                        {f.detalle}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div>
                        {s.customer?.name ?? s.buyerName ?? "—"}
                        {s.customer?.blocked && (
                          <span className="ml-2 text-xs bg-negative-soft text-negative px-1.5 py-0.5 rounded">
                            bloqueado
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-ink-muted">
                        {s.customer?.contact ?? s.buyerContact ?? "sin contacto"}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div>
                        {CURRENCY_SYMBOL[s.currency]} {montoExacto(f.acordado)}
                      </div>
                      {s.currency !== "USD" && (
                        <div className="text-xs text-ink-muted">
                          {tasaDe(s.currency)
                            ? `≈ US$ ${(f.acordado / tasaDe(s.currency)!).toFixed(2)}`
                            : `falta tasa ${s.currency}`}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {new Date(s.date).toLocaleDateString("es-AR", { timeZone: "UTC" })}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      {f.acciones && (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() =>
                              setPayFor({
                                saleId: s.id,
                                card: f.titulo,
                                buyer: s.customer?.name ?? s.buyerName ?? "",
                              })
                            }
                            className="text-xs border border-positive/40 text-positive rounded-md px-2 py-1 hover:bg-positive-soft"
                          >
                            Marcar pagado
                          </button>
                          <button
                            onClick={() => bloquear(s)}
                            className="text-xs border border-border text-ink-muted rounded-md px-2 py-1 hover:border-negative/40 hover:text-negative"
                            title="El comprador no cumplió: bloquearlo y liberar sus cartas reservadas"
                          >
                            Bloquear
                          </button>
                          <button
                            onClick={() => anular(s.id)}
                            className="text-ink-muted hover:text-negative px-1"
                            title="Anular venta"
                          >
                            ✕
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {pendientes.length > 0 && (
              <tfoot className="bg-paper border-t border-border">
                <tr>
                  <td colSpan={2} className="px-4 py-3 font-medium">
                    Total a cobrar
                  </td>
                  <td colSpan={3} className="px-4 py-3">
                    <span className="font-medium">
                      {totalPorMoneda
                        .map(([cur, total]) => `${CURRENCY_SYMBOL[cur]} ${montoExacto(total)}`)
                        .join(" · ")}
                    </span>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      ) : (
        <div className="bg-surface border border-border rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-paper border-b border-border text-left text-ink-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Fecha</th>
                <th className="px-4 py-2.5 font-medium">Carta</th>
                <th className="px-4 py-2.5 font-medium">Cliente</th>
                <th className="px-4 py-2.5 font-medium">Canal</th>
                <th className="px-4 py-2.5 font-medium">Cobrado</th>
                <th className="px-4 py-2.5 font-medium">Ganancia</th>
                <th className="px-4 py-2.5 font-medium">Margen</th>
                <th className="px-4 py-2.5 font-medium text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {concretadas.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-ink-muted">
                    Todavía no hay ventas cobradas.
                  </td>
                </tr>
              )}
              {concretadas.flatMap((s) =>
                filasDe(s).map((f) => (
                  <tr key={f.key} className="border-b border-border last:border-0">
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {new Date(s.date).toLocaleDateString("es-AR", { timeZone: "UTC" })}
                    </td>
                    <td className="px-4 py-2.5">
                      <div>{f.titulo}</div>
                      <div className="text-xs text-ink-muted truncate max-w-md" title={f.detalle}>
                        {f.detalle}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">{s.customer?.name ?? s.buyerName ?? "—"}</td>
                    <td className="px-4 py-2.5">{CHANNEL_LABEL[s.channel] ?? s.channel}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">US$ {montoExacto(f.cobradoUsd)}</td>
                    <td
                      className={`px-4 py-2.5 whitespace-nowrap ${f.gananciaUsd >= 0 ? "text-positive" : "text-negative"}`}
                    >
                      US$ {f.gananciaUsd.toFixed(2)}
                    </td>
                    <td className="px-4 py-2.5">
                      {f.cobradoUsd > 0 ? ((f.gananciaUsd / f.cobradoUsd) * 100).toFixed(1) : "0.0"}%
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {f.acciones && (
                        <button
                          onClick={() => anular(s.id)}
                          className="text-ink-muted hover:text-negative"
                          title="Anular venta"
                        >
                          ✕
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {payFor && (
        <PayModal
          card={payFor.card}
          buyer={payFor.buyer}
          saleId={payFor.saleId}
          onClose={() => setPayFor(null)}
          onDone={() => {
            setPayFor(null);
            load();
            avisar("Pago registrado: la venta pasó a concretadas");
          }}
        />
      )}
    </div>
  );
}

/**
 * Carga/actualiza la tasa de una moneda ("1 USD = X"). Queda historizada en el
 * backend, así que la misma tasa se usa después en el resto de la página.
 */
function TasaInput({
  currency,
  value,
  onSaved,
}: {
  currency: Currency;
  value: number | null;
  onSaved: (unitsPerUsd: number) => void;
}) {
  // El padre remonta este componente cuando cambia la tasa guardada (key),
  // así el input arranca con el valor vigente sin sincronizarlo a mano.
  const [input, setInput] = useState(value != null ? String(value) : "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function guardar() {
    const units = Number(input);
    if (!units || units <= 0) return setErr("Poné un número mayor a 0");
    setSaving(true);
    setErr(null);
    try {
      await api.post("/exchange-rate", { from: currency, unitsPerUsd: units });
      onSaved(units);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  const sinCambios = input.trim() === "" || Number(input) === value;

  return (
    <span className="flex items-center gap-1.5">
      <span>1 USD =</span>
      <input
        type="number"
        step="0.0001"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder={value == null ? "cargar" : undefined}
        className={`w-24 border rounded-md px-2 py-1 text-xs bg-surface focus:outline-none focus:ring-2 focus:ring-gold/40 ${
          value == null ? "border-negative/40" : "border-border"
        }`}
      />
      <span>{currency}</span>
      <button
        type="button"
        onClick={guardar}
        disabled={saving || sinCambios}
        className="text-gold-dark border border-gold-soft rounded-md px-2 py-1 hover:bg-gold-soft/40 disabled:opacity-40"
      >
        {saving ? "..." : "Guardar"}
      </button>
      {err && <span className="text-negative">{err}</span>}
    </span>
  );
}

function Tab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`text-sm px-3 py-1.5 rounded-md border transition-colors ${
        active
          ? "bg-ink text-white border-ink font-medium"
          : "bg-surface text-ink-muted border-border hover:border-ink/40"
      }`}
    >
      {children}
    </button>
  );
}
