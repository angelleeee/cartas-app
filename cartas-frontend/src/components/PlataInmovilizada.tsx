import { Link } from "react-router-dom";
import type { DashboardSummary } from "../api/types";
import { montoCorto, numero } from "../format";
import { Icono } from "./Iconos";

const usd = (n: number) => `US$ ${montoCorto(n)}`;
const cartas = (n: number) => `${numero(n)} ${n === 1 ? "carta" : "cartas"}`;

/** La plata puesta en lo que todavía no se vendió, dónde está y cuánto lleva más de 90 días. */
export function PlataInmovilizada({ datos: d }: { datos: DashboardSummary["inmovilizado"] }) {
  const partes = [
    { nombre: "En camino", ...d.enCamino },
    { nombre: "En Argentina, disponible", ...d.disponible },
    { nombre: "Reservado, sin cobrar", ...d.reservado },
  ];
  return (
    <section className="bg-surface border border-border rounded-lg px-5 py-4 mt-3 md:mt-4">
      <div className="flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-8">
        <div className="lg:w-72 shrink-0">
          <h2 className="flex items-center gap-2 text-sm text-ink-muted">
            <span className="text-gold-dark">
              <Icono nombre="inventario" />
            </span>
            Plata inmovilizada
          </h2>
          <p className="text-2xl font-semibold tracking-tight mt-1">{usd(d.usd)}</p>
          <p className="text-sm">sin vender · {cartas(d.cartas)}</p>
        </div>
        <dl className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-2">
          {partes.map((p) => (
            <div key={p.nombre} className="flex sm:block items-baseline justify-between gap-3">
              <dt className="text-xs text-ink-muted">{p.nombre}</dt>
              <dd className="text-right sm:text-left">
                <span className="font-medium">{usd(p.usd)}</span>
                <span className="block text-xs text-ink-muted">{cartas(p.cartas)}</span>
              </dd>
            </div>
          ))}
        </dl>
        <Link
          to={`/inventario?dias=${d.viejas.dias}&orden=antiguas`}
          className="lg:w-60 shrink-0 rounded-md border border-gold-soft bg-gold-soft/30 px-4 py-2.5 hover:bg-gold-soft/60"
        >
          <span className="block text-xs text-gold-dark">Más de {d.viejas.dias} días sin vender</span>
          <span className="block font-medium">{usd(d.viejas.usd)}</span>
          <span className="block text-xs text-ink-muted">
            {cartas(d.viejas.cartas)}
            {d.viejas.productos !== d.viejas.cartas && ` en ${numero(d.viejas.productos)} productos`} · ver en Inventario →
          </span>
        </Link>
      </div>
      <p className="text-xs text-ink-muted mt-3 pt-3 border-t border-border">
        A costo real: compra más envíos repartidos. No incluye gastos sin repartir.
        {d.sinCargar.cartas > 0 && ` Incluye ${cartas(d.sinCargar.cartas)} de lotes sin cargar (${usd(d.sinCargar.usd)}).`}
        {d.noLlegaron.cartas > 0 && ` Aparte, ${cartas(d.noLlegaron.cartas)} que no ${d.noLlegaron.cartas === 1 ? "llegó" : "llegaron"} (${usd(d.noLlegaron.usd)}).`}
      </p>
    </section>
  );
}
