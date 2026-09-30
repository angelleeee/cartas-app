import { PAISES, paisDe, separarContacto, telefonoWhatsapp, unirContacto } from "../aviso";

/**
 * El contacto del cliente: de qué país es y el número. Se guarda todo junto en
 * un solo texto ("+598 91 234 567"), así el país viaja con el contacto y el
 * aviso de Ventas sabe a dónde mandar el WhatsApp sin tener que adivinar.
 *
 * No tiene estado propio: el país y el número salen del valor que recibe, y
 * cualquiera de los dos que se toque devuelve el contacto ya armado.
 */
export function CampoContacto({
  valor,
  onChange,
  placeholder,
  className = "",
}: {
  valor: string;
  onChange: (contacto: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const { codigo, numero } = separarContacto(valor);
  const cls =
    "border border-border rounded-md px-3 py-2 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-gold/40";

  return (
    <div className={className}>
      <div className="flex gap-2">
        <select
          value={codigo}
          onChange={(e) => onChange(unirContacto(e.target.value, numero))}
          className={`${cls} w-40 shrink-0`}
          title={paisDe(codigo)?.nombre ?? "País"}
        >
          {PAISES.map((p) => (
            <option key={p.codigo} value={p.codigo}>
              +{p.codigo} {p.nombre}
            </option>
          ))}
        </select>
        <input
          value={numero}
          onChange={(e) => onChange(unirContacto(codigo, e.target.value))}
          placeholder={placeholder ?? "Teléfono / contacto"}
          className={`${cls} w-full`}
        />
      </div>
      <PistaWhatsapp contacto={valor} />
    </div>
  );
}

/**
 * Cómo va a quedar el contacto a la hora de avisarle por WhatsApp desde
 * Ventas. Se ve mientras se escribe, así un número mal cargado se nota acá y
 * no recién cuando hay que mandar el listado del pedido.
 */
export function PistaWhatsapp({ contacto }: { contacto: string }) {
  if (!contacto.trim()) return null;
  const telefono = telefonoWhatsapp(contacto);
  return telefono ? (
    <p className="text-xs text-positive mt-1">WhatsApp: +{telefono}</p>
  ) : (
    <p className="text-xs text-ink-muted mt-1">
      No se entiende como teléfono, así que no vas a poder avisarle por WhatsApp desde Ventas.
    </p>
  );
}
