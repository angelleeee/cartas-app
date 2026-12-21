import { useState } from "react";
import { Link } from "react-router-dom";
import { traerSaldoYuan } from "../api/yuan";
import { montoCorto } from "../format";

/**
 * Después de guardar algo en yuanes: si el saldo quedó en negativo, avisa que
 * falta cargar un cambio. Lo guardado queda guardado igual; el aviso se queda
 * hasta que se cierra.
 *
 *   const yuanes = useAvisoYuanes();
 *   ... después de guardar: yuanes.revisar();
 *   ... en el JSX: {yuanes.aviso}
 */
export function useAvisoYuanes() {
  const [faltan, setFaltan] = useState<number | null>(null);

  function revisar() {
    traerSaldoYuan()
      .then((s) => setFaltan(s.yuan < 0 ? -s.yuan : null))
      .catch(() => undefined);
  }

  const aviso =
    faltan != null ? (
      <div className="flex items-start justify-between gap-3 text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-md px-3 py-2">
        <p>
          ⚠️ Se guardó, pero el saldo de yuanes no alcanza: faltan <b>¥ {montoCorto(faltan)}</b>.{" "}
          <Link to="/yuanes" className="underline font-medium">
            Cargá el cambio en Yuanes
          </Link>
          .
        </p>
        <button type="button" onClick={() => setFaltan(null)} className="text-amber-900/70 hover:text-amber-900" title="Cerrar">
          ✕
        </button>
      </div>
    ) : null;

  return { aviso, revisar };
}
