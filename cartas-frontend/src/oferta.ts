/** Lo que hace falta de una carta para nombrarla en un mensaje. */
export interface CartaParaTexto {
  name?: string;
  player?: string | null;
  set?: string | null;
  year?: string | null;
  cardNumber?: string | null;
  insertName?: string | null;
  parallel?: string | null;
}

/**
 * "Lionel Messi · 2022 Prizm #10 · Silver": jugador, colección y lo que la
 * distingue. El insert "Base" no se nombra porque no le dice nada al cliente.
 */
export function describirCarta(c: CartaParaTexto): string {
  const coleccion = [c.year, c.set, c.cardNumber && `#${c.cardNumber}`].filter(Boolean).join(" ");
  const insert = c.insertName && c.insertName !== "Base" ? c.insertName : null;
  return [c.player || c.name, coleccion, insert, c.parallel].filter(Boolean).join(" · ");
}

/** Mensaje para ofrecerle a un cliente las cartas que andaba buscando. */
export function armarOferta(cliente: string, cartas: CartaParaTexto[]): string {
  const nombre = cliente.trim().split(/\s+/)[0] ?? "";
  const lista = cartas.map((c) => `🃏 ${describirCarta(c)}`).join("\n");
  return `¡Hola${nombre ? ` ${nombre}` : ""}! 👀 Me acordé de vos: ${
    cartas.length > 1 ? "me entraron estas bellezas" : "me entró esta belleza"
  } que andabas buscando:\n\n${lista}\n\n¿Te tienta alguna? 😏 Avisame y te la guardo.`;
}
