import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { Currency, DashboardSummary } from "../api/types";
import { TopBar } from "../components/TopBar";
import { PlataInmovilizada } from "../components/PlataInmovilizada";
import { StatCard } from "../components/StatCard";
import { Icono, type NombreIcono } from "../components/Iconos";
import { CURRENCY_SYMBOL, fechaCorta, montoCorto, numero } from "../format";
import { NombreVendedor } from "../components/NombreVendedor";

const usd = (n: number) => `US$ ${montoCorto(n)}`;

/** "US$ 138,98 + $ 282.500": lo pendiente se muestra en la moneda acordada, sin convertir. */
const enMonedas = (totales: Partial<Record<Currency, number>>) =>
  (Object.entries(totales) as [Currency, number][]).map(([m, n]) => `${CURRENCY_SYMBOL[m]} ${montoCorto(n)}`).join(" + ") ||
  "—";

function haceCuanto(fecha: string) {
  const dias = Math.floor((Date.now() - new Date(fecha).getTime()) / 86_400_000);
  if (dias <= 0) return "hoy";
  return dias === 1 ? "hace 1 día" : `hace ${dias} días`;
}

export function Dashboard() {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<DashboardSummary>("/dashboard/summary")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);

  const mes = new Date().toLocaleDateString("es-AR", { month: "long", year: "numeric" });

  return (
    <div>
      <TopBar title="Dashboard" subtitle={`Resumen del negocio · ${mes}`} />

      {error && (
        <div className="bg-negative-soft text-negative text-sm rounded-md px-4 py-3 mb-4">
          No se pudo conectar con la API ({error}). Verificá que el backend esté corriendo en el puerto 4000.
        </div>
      )}
      {!data && !error && <p className="text-sm text-ink-muted">Cargando...</p>}

      {data && (
        <>
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 md:gap-4">
            <StatCard label="Ventas del mes" value={usd(data.ventasDelMesUsd)} hint="Cobradas en el mes" icono="ventas" />
            <StatCard
              label="Ganancia del mes"
              value={usd(data.gananciaDelMesUsd)}
              tone={data.gananciaDelMesUsd >= 0 ? "positive" : "negative"}
              hint="Ventas − costo de las cartas (con envío)"
              icono="subida"
            />
            <StatCard
              label="Compras del mes (con envíos)"
              value={usd(data.comprasDelMesUsd)}
              hint={`Cartas ${usd(data.comprasCartasUsd)} + envíos ${usd(data.comprasEnviosUsd)}`}
              icono="compras"
            />
            <StatCard
              label="Otros gastos (sin envíos)"
              value={usd(data.gastosDelMesUsd)}
              tone={data.gastosDelMesUsd > 0 ? "negative" : "default"}
              hint="Del mes. Los envíos están en Compras del mes"
              icono="gastos"
            />
            <StatCard
              label="Productos en inventario"
              value={numero(data.productosEnInventario)}
              hint="Sin contar los vendidos"
              icono="inventario"
            />
          </div>

          <PlataInmovilizada datos={data.inmovilizado} />

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 md:gap-4 mt-4">
            <Panel
              titulo="Por cobrar"
              icono="reloj"
              resumen={data.porCobrar.clientes > 0 ? `${data.porCobrar.clientes} cliente(s) · ${enMonedas(data.porCobrar.totales)}` : undefined}
              enlace={{ to: "/ventas", texto: "Ver ventas" }}
              vacio={data.porCobrar.lista.length === 0 && "No hay nada pendiente de cobro."}
            >
              {data.porCobrar.lista.map((c, i) => (
                <Renglon
                  key={i}
                  titulo={c.nombre}
                  detalle={`${c.cartas} carta(s) · esperando ${haceCuanto(c.desde)}`}
                  valor={enMonedas(c.totales)}
                />
              ))}
            </Panel>

            <Panel
              titulo="Últimas ventas"
              icono="ventas"
              enlace={{ to: "/ventas?vista=concretadas", texto: "Ver concretadas" }}
              vacio={data.ultimasVentas.length === 0 && "Todavía no hay ventas cobradas."}
            >
              {data.ultimasVentas.map((v) => (
                <Renglon
                  key={v.id}
                  titulo={v.detalle}
                  detalle={`${v.comprador} · ${fechaCorta(v.fecha)}`}
                  valor={usd(v.cobradoUsd)}
                  nota={
                    <span className={v.gananciaUsd >= 0 ? "text-positive" : "text-negative"}>
                      {v.gananciaUsd >= 0 ? "+" : ""}
                      {usd(v.gananciaUsd)} de ganancia
                    </span>
                  }
                />
              ))}
            </Panel>

            <Panel
              titulo="Lotes por cargar"
              icono="inventario"
              resumen={data.lotesPorCargar.total > 0 ? `${data.lotesPorCargar.total} lote(s)` : undefined}
              enlace={{ to: "/compras", texto: "Ir a Compras" }}
              vacio={data.lotesPorCargar.lista.length === 0 && "Todos los lotes tienen sus cartas cargadas."}
            >
              {data.lotesPorCargar.lista.map((l) => (
                <Renglon
                  key={l.id}
                  titulo={l.nombre}
                  detalle={`${l.vendedor} · ${fechaCorta(l.fecha)}`}
                  valor={l.cantidad == null ? "Sin cargar" : `${l.cargadas} de ${l.cantidad}`}
                  nota={l.cantidad == null ? undefined : `faltan ${l.faltan}`}
                />
              ))}
            </Panel>

            <Panel
              titulo="Envíos marítimos sin llegar"
              icono="envios"
              enlace={{ to: "/envios", texto: "Ver envíos" }}
              vacio={data.barcos.length === 0 && "No hay barcos armándose ni en camino."}
            >
              {data.barcos.map((b) => (
                <Renglon
                  key={b.id}
                  to={`/envios?id=${b.id}`}
                  titulo={b.name}
                  detalle={b.departureDate ? `Salió ${fechaCorta(b.departureDate)}` : "Sin fecha de salida"}
                  valor={`${b.cartas} carta(s)`}
                  nota={b.status === "EN_TRANSITO" ? "En camino" : "Armando"}
                />
              ))}
            </Panel>
          </div>

          <ComprasPorVendedor vendedores={data.vendedores} />
        </>
      )}
    </div>
  );
}

const CRITERIOS = [
  { id: "compras", nombre: "Frecuencia" },
  { id: "gastadoUsd", nombre: "Plata gastada" },
  { id: "cartas", nombre: "Cartas" },
] as const;
const CUANTOS_VENDEDORES = 10;

/**
 * A quién se le compra: los vendedores ordenados por frecuencia, plata o
 * cartas, con una barra que compara y el porcentaje sobre el total.
 */
function ComprasPorVendedor({ vendedores }: { vendedores: DashboardSummary["vendedores"] }) {
  const [criterio, setCriterio] = useState<(typeof CRITERIOS)[number]["id"]>("compras");
  const [todos, setTodos] = useState(false);
  const ordenados = [...vendedores].sort((a, b) => b[criterio] - a[criterio] || b.gastadoUsd - a.gastadoUsd);
  const visibles = todos ? ordenados : ordenados.slice(0, CUANTOS_VENDEDORES);
  const total = vendedores.reduce((a, v) => a + v[criterio], 0);
  const maximo = ordenados[0]?.[criterio] || 1;
  const compras = vendedores.reduce((a, v) => a + v.compras, 0);
  const gastado = vendedores.reduce((a, v) => a + v.gastadoUsd, 0);

  return (
    <section className="bg-surface border border-border rounded-lg shadow-card mt-4">
      <header className="flex flex-wrap items-center gap-3 px-5 py-3.5 border-b border-border">
        <span className="text-gold-dark">
          <Icono nombre="vendedores" />
        </span>
        <div className="min-w-0">
          <h2 className="font-medium">Compras por vendedor</h2>
          <p className="text-xs text-ink-muted">
            {vendedores.length} vendedor(es) · {compras} compra(s) · {usd(gastado)} sin envíos · desde siempre
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 sm:ml-auto" role="group" aria-label="Ordenar vendedores por">
          {CRITERIOS.map((c) => (
            <button
              key={c.id}
              onClick={() => setCriterio(c.id)}
              aria-pressed={criterio === c.id}
              className={`text-xs border rounded-md px-2.5 py-1 ${
                criterio === c.id ? "bg-ink border-ink text-white" : "border-border text-ink-muted hover:text-ink"
              }`}
            >
              {c.nombre}
            </button>
          ))}
        </div>
      </header>
      {vendedores.length === 0 ? (
        <p className="px-5 py-6 text-sm text-ink-muted">Todavía no hay compras cargadas.</p>
      ) : (
        <div className="overflow-x-auto max-md:p-3">
          <table className="tabla-tarjetas w-full text-sm">
            <thead className="bg-paper border-b border-border text-ink-muted">
              <tr>
                <th className="px-5 py-2 text-left font-medium">Vendedor</th>
                <th className="px-3 py-2 text-left font-medium w-1/3 hidden sm:table-cell">Del total</th>
                <th className="px-3 py-2 text-right font-medium">Compras</th>
                <th className="px-3 py-2 text-right font-medium">Cartas</th>
                <th className="px-3 py-2 text-right font-medium">Gastado</th>
                <th className="px-5 py-2 text-right font-medium hidden md:table-cell">Última compra</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((v) => (
                <tr key={v.id} className="border-b border-border last:border-0">
                  <td className="tt-titulo px-5 py-2">
                    <NombreVendedor seller={v} />
                  </td>
                  <td className="tt-vacia px-3 py-2 hidden sm:table-cell">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2 rounded-full bg-paper overflow-hidden">
                        <div className="h-full rounded-full bg-gold" style={{ width: `${(v[criterio] / maximo) * 100}%` }} />
                      </div>
                      <span className="text-xs text-ink-muted w-10 text-right">
                        {total > 0 ? Math.round((v[criterio] / total) * 100) : 0}%
                      </span>
                    </div>
                  </td>
                  <td data-label="Compras" className="px-3 py-2 text-right">{v.compras}</td>
                  <td data-label="Cartas" className="px-3 py-2 text-right">{numero(v.cartas)}</td>
                  <td data-label="Gastado" className="px-3 py-2 text-right whitespace-nowrap">{usd(v.gastadoUsd)}</td>
                  <td data-label="Última compra" className="px-5 py-2 text-right whitespace-nowrap text-ink-muted hidden md:table-cell">
                    {fechaCorta(v.ultima)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {vendedores.length > CUANTOS_VENDEDORES && (
        <button
          onClick={() => setTodos((t) => !t)}
          className="w-full border-t border-border py-2.5 text-xs text-gold-dark hover:bg-paper/60"
        >
          {todos ? "Ver solo los primeros 10" : `Ver los ${vendedores.length} vendedores`}
        </button>
      )}
    </section>
  );
}

/** Una tarjeta del Dashboard: título, link a la página completa y sus renglones. */
function Panel({
  titulo,
  icono,
  resumen,
  enlace,
  vacio,
  children,
}: {
  titulo: string;
  icono: NombreIcono;
  resumen?: string;
  enlace: { to: string; texto: string };
  vacio?: string | false;
  children: ReactNode;
}) {
  return (
    <section className="bg-surface border border-border rounded-lg shadow-card flex flex-col">
      <header className="flex items-center gap-3 px-5 py-3.5 border-b border-border">
        <span className="text-gold-dark">
          <Icono nombre={icono} />
        </span>
        <div className="min-w-0">
          <h2 className="font-medium">{titulo}</h2>
          {resumen && <p className="text-xs text-ink-muted">{resumen}</p>}
        </div>
        <Link to={enlace.to} className="ml-auto text-xs text-gold-dark hover:underline whitespace-nowrap">
          {enlace.texto} →
        </Link>
      </header>
      {vacio ? <p className="px-5 py-6 text-sm text-ink-muted">{vacio}</p> : <ul className="divide-y divide-border">{children}</ul>}
    </section>
  );
}

function Renglon({
  titulo,
  detalle,
  valor,
  nota,
  to,
}: {
  titulo: string;
  detalle: string;
  valor: string;
  nota?: ReactNode;
  to?: string;
}) {
  const contenido = (
    <>
      <div className="min-w-0">
        <p className="text-sm truncate" title={titulo}>
          {titulo}
        </p>
        <p className="text-xs text-ink-muted truncate">{detalle}</p>
      </div>
      <div className="ml-auto text-right shrink-0">
        <p className="text-sm font-medium">{valor}</p>
        {nota && <p className="text-xs text-ink-muted">{nota}</p>}
      </div>
    </>
  );
  const cls = "flex items-center gap-3 px-5 py-2.5";
  return (
    <li>
      {to ? (
        <Link to={to} className={`${cls} hover:bg-paper/60`}>
          {contenido}
        </Link>
      ) : (
        <div className={cls}>{contenido}</div>
      )}
    </li>
  );
}
