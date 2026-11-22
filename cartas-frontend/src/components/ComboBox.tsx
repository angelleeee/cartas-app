import { useId } from "react";

interface ComboBoxProps {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  placeholder?: string;
  // Aclaración al pasar el mouse, para carteles que no entran en el campo.
  title?: string;
  className?: string;
  // Usar una lista de sugerencias (<datalist>) que ya está en la página en vez
  // de armar una propia: con muchos campos iguales (ej: cargar un lote) cada
  // uno repetía la lista entera y la página se volvía lenta.
  listId?: string;
}

/**
 * Selector editable: muestra los valores ya cargados como sugerencias
 * (datalist nativo) pero permite escribir uno nuevo sobre la marcha.
 * Ideal para colección/insert/paralela, que crecen constantemente y no
 * son una lista cerrada.
 */
export function ComboBox({ value, onChange, options, placeholder, title, className, listId }: ComboBoxProps) {
  const propio = useId();
  const id = listId ?? propio;
  return (
    <>
      <input
        list={id}
        value={value}
        placeholder={placeholder}
        title={title}
        onChange={(e) => onChange(e.target.value)}
        className={
          className ??
          "border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gold/40"
        }
        autoComplete="off"
      />
      {!listId && (
        <datalist id={id}>
          {options.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      )}
    </>
  );
}
