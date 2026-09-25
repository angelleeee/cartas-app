import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { DashboardSummary } from "../api/types";
import { TopBar } from "../components/TopBar";
import { StatCard } from "../components/StatCard";

const fmt = (n: number) => `US$ ${n.toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;

export function Dashboard() {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<DashboardSummary>("/dashboard/summary")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);

  return (
    <div>
      <TopBar title="Dashboard" subtitle="Resumen del negocio" />

      {error && (
        <div className="bg-negative-soft text-negative text-sm rounded-md px-4 py-3 mb-4">
          No se pudo conectar con la API ({error}). Verificá que el backend esté corriendo en el puerto 4000.
        </div>
      )}

      {data && (
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-3 md:gap-4">
          <StatCard label="Productos en inventario" value={String(data.productosEnInventario)} />
          <StatCard
            label="Compras del mes"
            value={fmt(data.comprasDelMesUsd)}
            hint={`Cartas ${fmt(data.comprasCartasUsd)} + envíos ${fmt(data.comprasEnviosUsd)}`}
          />
          <StatCard label="Ventas del mes" value={fmt(data.ventasDelMesUsd)} hint="Cobradas en el mes" />
          <StatCard
            label="Ganancia del mes"
            value={fmt(data.gananciaDelMesUsd)}
            tone={data.gananciaDelMesUsd >= 0 ? "positive" : "negative"}
            hint="Ventas − costo de las cartas (con envío)"
          />
          <StatCard
            label="Gastos del mes"
            value={fmt(data.gastosDelMesUsd)}
            tone="negative"
            hint="Sin envíos (ya están en compras)"
          />
        </div>
      )}
    </div>
  );
}
