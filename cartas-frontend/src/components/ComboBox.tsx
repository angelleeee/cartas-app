import { useId } from "react";

interface ComboBoxProps {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  placeholder?: string;
  // Aclaración al pasar el mouse, para carteles que no entran en el campo.
  title?: string;
  className?: string;
}

/**
 * Selector editable: muestra los valores ya cargados como sugerencias
 * (datalist nativo) pero permite escribir uno nuevo sobre la marcha.
 * Ideal para colección/insert/paralela, que crecen constantemente y no
 * son una lista cerrada.
 */
export function ComboBox({ value, onChange, options, placeholder, title, className }: ComboBoxProps) {
  const id = useId();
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
      <datalist id={id}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </>
  );
}
