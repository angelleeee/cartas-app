import { useEffect, useRef, useState } from "react";

/**
 * El cartelito verde de "✓ listo" que se va solo a los 3 segundos. Si llega
 * otro aviso antes, el nuevo dura sus 3 segundos completos.
 */
export function useAviso(): [string | null, (msg: string) => void] {
  const [aviso, setAviso] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const avisar = (msg: string) => {
    clearTimeout(timer.current);
    setAviso(msg);
    timer.current = setTimeout(() => setAviso(null), 3000);
  };
  return [aviso, avisar];
}
