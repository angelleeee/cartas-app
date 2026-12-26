import { useState } from "react";
import { Modal } from "./Modal";
import { enMoneda } from "../format";
import {
  armarMensaje,
  CANTIDAD_DE_SALUDOS,
  CIERRE_DEFAULT,
  ENTREGA_DEFAULT,
  fechaEntregaTexto,
  linkWhatsapp,
  saludoPara,
  telefonoWhatsapp,
  totalesPorMoneda,
  type LineaAviso,
} from "../aviso";

// Quién entrega y el saludo final casi no cambian de un pedido a otro: se
// recuerdan en el navegador para no volver a escribirlos cada vez.
const RECORDADO = {
  entrega: "aviso.entrega",
  cierre: "aviso.cierre",
} as const;

const recordar = (clave: string, valor: string) => {
  try {
    localStorage.setItem(clave, valor);
  } catch {
    // Navegador sin storage disponible: se sigue usando el valor por defecto.
  }
};

const recordado = (clave: string, porDefecto: string) => {
  try {
    return localStorage.getItem(clave) ?? porDefecto;
  } catch {
    return porDefecto;
  }
};

/**
 * "Avisar al cliente": arma el listado de lo que compró con los montos y el
 * total, deja personalizar el texto y lo abre en WhatsApp ya escrito. El envío
 * lo hace el cliente de WhatsApp — acá solo se prepara el mensaje.
 */
export function AvisoModal({
  cliente,
  contacto,
  lineas,
  onClose,
}: {
  cliente: string;
  contacto: string | null;
  lineas: LineaAviso[];
  onClose: () => void;
}) {
  const [variante, setVariante] = useState(0);
  const [saludo, setSaludo] = useState(() => saludoPara(cliente));
  const [editandoTexto, setEditandoTexto] = useState(false);
  const [entrega, setEntrega] = useState(() => recordado(RECORDADO.entrega, ENTREGA_DEFAULT));
  const [cierre, setCierre] = useState(() => recordado(RECORDADO.cierre, CIERRE_DEFAULT));
  const [conDetalle, setConDetalle] = useState(true);
  // Sin fecha por defecto, para no mandar un día equivocado sin querer: hasta
  // que se cargue, el mensaje simplemente no dice cuándo se entrega.
  const [fecha, setFecha] = useState("");
  // El pedido queda congelado al abrir el aviso: si la página se refresca por
  // detrás (por ejemplo al cobrar otra venta), el texto escrito no se pierde.
  const [items] = useState(lineas);
  const [telefono, setTelefono] = useState(() => telefonoWhatsapp(contacto) ?? "");
  // El mensaje sale armado de los campos de arriba; editarlo a mano es el
  // último paso. Volver a tocar un campo lo rearma y descarta esa edición.
  const [editado, setEditado] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const texto =
    editado ?? armarMensaje({ lineas: items, saludo, entrega, fecha, cierre, conDetalle });

  const cls =
    "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";
  const totales = totalesPorMoneda(items);
  const sinTelefono = telefono.replace(/\D/g, "").length < 8;

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setCopiado(false);
    }
  }

  function abrirWhatsapp() {
    // Navegar al link en vez de window.open: el navegador ve que es un enlace
    // de otra aplicación, se lo pasa a WhatsApp y deja la página como está. Con
    // window.open quedaba una pestaña en blanco dando vueltas.
    window.location.href = linkWhatsapp(telefono, texto);
  }

  return (
    <Modal title={`Avisar a ${cliente}`} onClose={onClose} wide>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-3">
          <div>
            <div className="flex items-baseline justify-between mb-1">
              <label className="text-xs text-ink-muted">Saludo</label>
              <button
                type="button"
                onClick={() => {
                  const siguiente = (variante + 1) % CANTIDAD_DE_SALUDOS;
                  setVariante(siguiente);
                  setEditado(null);
                  setSaludo(saludoPara(cliente, new Date(), siguiente));
                }}
                className="text-xs text-gold-dark hover:underline"
              >
                🎲 Otra frase
              </button>
            </div>
            <input
              className={cls}
              value={saludo}
              onChange={(e) => {
                setEditado(null);
                setSaludo(e.target.value);
              }}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="text-xs text-ink-muted block mb-1">Quién lo entrega</label>
              <input
                className={cls}
                value={entrega}
                placeholder="Nadie (no se menciona)"
                onChange={(e) => {
                  setEditado(null);
                  setEntrega(e.target.value);
                  recordar(RECORDADO.entrega, e.target.value);
                }}
              />
            </div>
            <div>
              <label className="text-xs text-ink-muted block mb-1">Cuándo lo entrega</label>
              <input
                className={cls}
                type="date"
                value={fecha}
                onChange={(e) => {
                  setEditado(null);
                  setFecha(e.target.value);
                }}
              />
              <p className="text-xs text-ink-muted mt-1">
                {fecha ? `Se lee "el ${fechaEntregaTexto(fecha)}".` : "Sin fecha no se menciona."}
              </p>
            </div>
          </div>
          <div>
            <label className="text-xs text-ink-muted block mb-1">Cierre</label>
            <input
              className={cls}
              value={cierre}
              onChange={(e) => {
                setEditado(null);
                setCierre(e.target.value);
                recordar(RECORDADO.cierre, e.target.value);
              }}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={conDetalle}
              onChange={(e) => {
                setEditado(null);
                setConDetalle(e.target.checked);
              }}
              className="accent-gold-dark"
            />
            Incluir el detalle de cada carta (colección, insert, paralela)
          </label>
          <div>
            <label className="text-xs text-ink-muted block mb-1">WhatsApp del cliente</label>
            <input
              className={cls}
              value={telefono}
              placeholder="54911..."
              onChange={(e) => setTelefono(e.target.value)}
            />
            <p className="text-xs text-ink-muted mt-1">
              {sinTelefono
                ? contacto
                  ? `El contacto anotado ("${contacto}") no parece un teléfono: escribilo con código de país.`
                  : "Este cliente no tiene teléfono anotado: escribilo con código de país."
                : `Abre el chat con +${telefono.replace(/\D/g, "")} en la aplicación de WhatsApp.`}
            </p>
          </div>
          <div className="text-xs text-ink-muted border-t border-border pt-2">
            {items.length} ítem(s) ·{" "}
            <b className="text-ink">
              {totales.map(([moneda, monto]) => enMoneda(monto, moneda)).join(" + ")}
            </b>
          </div>
        </div>

        <div className="flex flex-col min-h-80">
          <div className="flex items-baseline justify-between mb-1">
            <span className="text-xs text-ink-muted">{editandoTexto ? "Editando el mensaje" : "Así lo va a ver"}</span>
            <button type="button" onClick={() => setEditandoTexto((e) => !e)} className="text-xs text-gold-dark hover:underline">
              {editandoTexto ? "👀 Ver cómo queda" : "✎ Editar a mano"}
            </button>
          </div>
          {editandoTexto ? (
            <>
              <textarea
                value={texto}
                onChange={(e) => setEditado(e.target.value)}
                aria-label="Mensaje"
                rows={16}
                className={`${cls} flex-1 text-sm leading-relaxed resize-none`}
              />
              <p className="text-xs text-ink-muted mt-1">Si cambiás algún campo de la izquierda, el mensaje se vuelve a armar.</p>
            </>
          ) : (
            <div className="flex-1 rounded-lg bg-[#e9e2d8] p-3 overflow-y-auto max-h-[28rem]">
              <div className="ml-auto max-w-[95%] w-fit rounded-lg rounded-tr-none bg-[#d9fdd3] px-3 py-2 text-sm leading-relaxed shadow-sm whitespace-pre-wrap break-words">
                <TextoDeChat texto={texto} />
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap justify-end gap-2 pt-4">
        <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
          Cancelar
        </button>
        <button onClick={copiar} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
          {copiado ? "✓ Copiado" : "Copiar texto"}
        </button>
        <button
          onClick={abrirWhatsapp}
          disabled={sinTelefono}
          className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
          title={sinTelefono ? "Falta el teléfono del cliente" : "Abre la aplicación de WhatsApp con el mensaje escrito"}
        >
          Abrir WhatsApp
        </button>
      </div>
    </Modal>
  );
}

/** El mensaje como se ve en WhatsApp: lo que va entre asteriscos, en negrita. */
function TextoDeChat({ texto }: { texto: string }) {
  return <>{texto.split(/\*([^*\n]+)\*/g).map((parte, i) => (i % 2 ? <b key={i}>{parte}</b> : parte))}</>;
}
