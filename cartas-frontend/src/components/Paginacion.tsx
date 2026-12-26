import { useRef } from "react";
import { numero } from "../format";
import { TAMANIOS_PAGINA } from "../usePaginacion";

/**
 * Números de página a mostrar: siempre la primera y la última, y las vecinas
 * de la actual. Los huecos se marcan con null ("…").
 */
function numerosDePagina(actual: number, ultima: number): (number | null)[] {
  const visibles = new Set([1, ultima, actual - 1, actual, actual + 1]);
  // Cerca de los bordes se muestran un par más para que no quede "1 … 3".
  if (actual <= 3) [2, 3, 4].forEach((n) => visibles.add(n));
  if (actual >= ultima - 2) [ultima - 1, ultima - 2, ultima - 3].forEach((n) => visibles.add(n));
  const nums = [...visibles].filter((n) => n >= 1 && n <= ultima).sort((a, b) => a - b);
  const res: (number | null)[] = [];
  nums.forEach((n, i) => {
    if (i > 0 && n - nums[i - 1] > 1) res.push(nums[i - 1] + 2 === n ? nums[i - 1] + 1 : null);
    res.push(n);
  });
  return res;
}

/**
 * Barra de una tabla paginada. Arriba de la tabla va completa: «Mostrando
 * 51–100 de 726», los botones « Anterior / 1 2 3 … / Siguiente » y cuántas
 * filas por página. Abajo (`abajo`) van solo los botones, para pasar de
 * página sin volver a subir.
 */
export function Paginacion({
  page,
  pageSize,
  total,
  onPage,
  onPageSize,
  unidad,
  abajo = false,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  onPageSize: (pageSize: number) => void;
  /** Qué se cuenta, si no son filas (ej: "clientes"). */
  unidad?: string;
  abajo?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const ultima = Math.max(1, Math.ceil(total / pageSize));
  const desde = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const hasta = Math.min(page * pageSize, total);

  // Desde los botones de abajo se vuelve al principio de la tabla.
  function irA(n: number) {
    if (n < 1 || n > ultima || n === page) return;
    onPage(n);
    const tabla = abajo ? ref.current?.previousElementSibling : null;
    if (tabla && tabla.getBoundingClientRect().top < 0) tabla.scrollIntoView({ block: "start" });
  }

  const boton = "min-w-8 h-8 px-2 rounded-md border text-xs disabled:opacity-40 disabled:cursor-default";

  if (abajo && ultima <= 1) return null;

  return (
    <div
      ref={ref}
      className={`flex flex-col sm:flex-row sm:items-center gap-3 text-sm text-ink-muted ${
        abajo ? "mt-3 sm:justify-center" : "mb-3"
      }`}
    >
      {!abajo && (
        <span>
          {total === 0 ? (
            "Sin resultados"
          ) : (
            <>
              Mostrando{" "}
              <b className="text-ink font-medium">
                {numero(desde)}–{numero(hasta)}
              </b>{" "}
              de <b className="text-ink font-medium">{numero(total)}</b>
              {unidad ? ` ${unidad}` : ""}
            </>
          )}
        </span>
      )}

      {ultima > 1 && (
        <nav className="flex flex-wrap items-center gap-1 sm:mx-auto" aria-label="Páginas">
          <button
            onClick={() => irA(page - 1)}
            disabled={page <= 1}
            className={`${boton} border-border bg-surface hover:bg-paper hover:text-ink`}
          >
            « Anterior
          </button>
          {numerosDePagina(page, ultima).map((n, i) =>
            n === null ? (
              <span key={`hueco-${i}`} className="px-1">
                …
              </span>
            ) : (
              <button
                key={n}
                onClick={() => irA(n)}
                aria-current={n === page ? "page" : undefined}
                className={`${boton} ${
                  n === page
                    ? "border-ink bg-ink text-white font-medium"
                    : "border-border bg-surface hover:bg-paper hover:text-ink"
                }`}
              >
                {n}
              </button>
            ),
          )}
          <button
            onClick={() => irA(page + 1)}
            disabled={page >= ultima}
            className={`${boton} border-border bg-surface hover:bg-paper hover:text-ink`}
          >
            Siguiente »
          </button>
        </nav>
      )}

      {!abajo && (
        <label className="flex items-center gap-2 text-xs sm:ml-auto">
          Filas por página
          <select
            value={pageSize}
            onChange={(e) => onPageSize(Number(e.target.value))}
            className="border border-border rounded-md px-2 py-1 bg-surface text-ink"
          >
            {TAMANIOS_PAGINA.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
