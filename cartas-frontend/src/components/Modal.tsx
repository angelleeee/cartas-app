import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  // Más ancha, para formularios con varias columnas.
  wide?: boolean;
  // Intermedia, para listas con botones en cada fila.
  medium?: boolean;
}

// Ventanas abiertas, en orden de apertura. Escape cierra solo la de arriba:
// si alguna vez se abre una sobre otra, no se cierran las dos de un saque.
const abiertas: symbol[] = [];

export function Modal({ title, onClose, children, wide, medium }: ModalProps) {
  // Por referencia: el efecto del Escape se engancha una sola vez, aunque el
  // onClose venga como función nueva en cada render.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const id = Symbol();
    abiertas.push(id);
    const alApretar = (e: KeyboardEvent) => {
      // Si algo de adentro ya usó el Escape (por ejemplo cerrar la lista de
      // sugerencias de un campo), la ventana se queda abierta.
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (abiertas[abiertas.length - 1] !== id) return;
      onCloseRef.current();
    };
    document.addEventListener("keydown", alApretar);
    return () => {
      document.removeEventListener("keydown", alApretar);
      abiertas.splice(abiertas.indexOf(id), 1);
    };
  }, []);

  // El clic de afuera cierra la ventana, pero solo si EMPEZÓ afuera. Al
  // seleccionar el texto de un campo se suele soltar el mouse fuera de la
  // ventana, y el navegador dispara ese clic sobre el fondo: se cerraba sola
  // y se perdía lo que se estaba editando.
  const empezoAfuera = useRef(false);

  return (
    <div
      className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4"
      onMouseDown={(e) => {
        empezoAfuera.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (empezoAfuera.current && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`bg-surface border border-border rounded-lg p-4 sm:p-5 w-full ${wide ? "max-w-4xl" : medium ? "max-w-2xl" : "max-w-md"} max-h-[calc(100dvh-2rem)] overflow-y-auto shadow-xl`}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-medium text-lg">{title}</h2>
          <button onClick={onClose} className="text-ink-muted hover:text-ink text-xl leading-none">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
