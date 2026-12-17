import type { Product } from "../../../api/types";
import type { Precio } from "../../../components/PrecioModal";
import { CURRENCY_SYMBOL, fechaCorta, montoCorto, enPesos } from "../../../format";
import { Link } from "react-router-dom";

/** Costo de una unidad: compra + envío repartido (+ gastos propios de la carta). */
export function CeldaCosto({ costo }: { costo: Product["costo"] }) {
  if (!costo || costo.costoRealUnitarioUsd <= 0) return <span className="text-xs text-ink-muted">—</span>;
  const partes = [`Compra US$ ${montoCorto(costo.compraUsd)}`, `envío US$ ${montoCorto(costo.envioUsd)}`];
  if (costo.gastosUsd > 0) partes.push(`otros gastos US$ ${montoCorto(costo.gastosUsd)}`);
  return (
    <span title={partes.join(" + ")}>
      US$ {montoCorto(costo.costoRealUnitarioUsd)}
      {costo.envioUsd <= 0 && <span className="block text-xs text-ink-muted">sin envío aún</span>}
    </span>
  );
}

/**
 * El precio al que se ofrece, o un botón para anotarlo. Tocarlo lo cambia. En
 * dólares muestra debajo lo que son en pesos al dólar de hoy. Un lote lleva el
 * precio total y lo que sale cada carta.
 */
export function CeldaPrecio({
  precio,
  tasa,
  onAnotar,
  etiqueta = "Precio",
  porCarta,
}: {
  // undefined: no corresponde (ej: la carta ya está vendida).
  precio: Precio | null | undefined;
  tasa: number | null;
  onAnotar: () => void;
  etiqueta?: string;
  porCarta?: number;
}) {
  if (precio === undefined) return <span className="text-xs text-ink-muted">—</span>;
  if (!precio) {
    return (
      <button
        onClick={onAnotar}
        className="text-xs border border-dashed border-border rounded-md px-2 py-1 text-ink-muted hover:text-ink hover:border-ink/40 whitespace-nowrap"
        title={`Anotar el ${etiqueta.toLowerCase()} (en pesos o dólares)`}
      >
        + {etiqueta}
      </button>
    );
  }
  const porUnidad = porCarta && porCarta > 1 ? precio.amount / porCarta : null;
  return (
    <div>
      <button
        onClick={onAnotar}
        className="text-sm font-medium hover:underline whitespace-nowrap"
        title={`Cambiar el ${etiqueta.toLowerCase()}`}
      >
        {CURRENCY_SYMBOL[precio.currency]} {montoCorto(precio.amount)}
      </button>
      {precio.currency === "USD" && tasa && (
        <div className="text-xs text-ink-muted" title={`Al dólar de hoy ($${montoCorto(tasa)})`}>
          ≈ $ {montoCorto(enPesos(precio.amount, tasa))}
        </div>
      )}
      {porUnidad != null && (
        <div className="text-xs text-ink-muted">
          {CURRENCY_SYMBOL[precio.currency]} {montoCorto(porUnidad)} c/u
        </div>
      )}
    </div>
  );
}

/** Botones al envío de Card Hobby (en Gastos) y al barco (en Envíos marítimos). */
export function CeldaEnvio({ envio, barco }: { envio: Product["envio"]; barco: Product["barco"] }) {
  if (!envio && !barco) {
    return (
      <span className="text-xs text-ink-muted" title="Todavía no está en ningún envío de Card Hobby ni en un barco">
        —
      </span>
    );
  }
  return (
    <div className="flex flex-col items-start gap-1">
      {envio && (
        <Link
          to={`/gastos?envio=${envio.id}`}
          className="text-xs border border-border rounded-md px-2 py-1 text-ink-muted hover:text-ink hover:border-ink/40"
          title={`Ver en Gastos el envío de ${envio.seller?.name ?? "Card Hobby"} del ${fechaCorta(envio.date)}`}
        >
          Ver envío →
        </Link>
      )}
      {barco && (
        <Link
          to={`/envios?id=${barco.id}`}
          className="text-xs border border-border rounded-md px-2 py-1 text-ink-muted hover:text-ink hover:border-ink/40"
          title={`Ver el envío marítimo «${barco.name}»`}
        >
          🚢 {barco.name} →
        </Link>
      )}
    </div>
  );
}
