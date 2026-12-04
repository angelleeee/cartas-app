import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { Currency, DashboardSummary } from "../api/types";
import { TopBar } from "../components/TopBar";
import { StatCard } from "../components/StatCard";
import { Icono, type NombreIcono } from "../components/Iconos";
import { CURRENCY_SYMBOL, fechaCorta, montoCorto } from "../format";

const usd = (n: number) => `US$ ${montoCorto(n)}`;

/** "US$ 138.98 + $ 282500": lo pendiente se muestra en la moneda acordada, sin convertir. */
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
              label="Compras del mes"
              value={usd(data.comprasDelMesUsd)}
              hint={`Cartas ${usd(data.comprasCartasUsd)} + envíos ${usd(data.comprasEnviosUsd)}`}
              icono="compras"
            />
            <StatCard
              label="Gastos del mes"
              value={usd(data.gastosDelMesUsd)}
              tone={data.gastosDelMesUsd > 0 ? "negative" : "default"}
              hint="Sin envíos (ya están en compras)"
              icono="gastos"
            />
            <StatCard
              label="Productos en inventario"
              value={String(data.productosEnInventario)}
              hint="Sin contar los vendidos"
              icono="inventario"
            />
          </div>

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
        </>
      )}
    </div>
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
