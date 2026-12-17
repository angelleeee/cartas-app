import type { Currency } from "../../api/types";
import type { TipoForm, CardValues, CardDraft, ChecklistOpts } from "./tipos";

export const emptyForm = (rateUnitsPerUsd: string) => ({
  // Se conservan entre cargas para agilizar (mismo vendedor/tanda):
  tipo: "CARTA" as TipoForm,
  sellerId: "",
  date: new Date().toISOString().slice(0, 10),
  currency: "CNY" as Currency,
  unitsPerUsd: rateUnitsPerUsd,
  // Precio pagado por TODO el lote; se reparte entre las cartas.
  price: "",
  // Solo para accesorios: se cargan con nombre y descripción, sin colección.
  accName: "",
  accDescription: "",
  // Solo para lotes sin detalle.
  lotName: "",
  // Solo para lotes completos: de qué colección es el set que se compró.
  lotSet: "",
  lotInsert: "",
  lotParallel: "",
  lotSport: "",
  // Lista de jugadores pegada (uno por línea); vacía = se cargan después.
  lotPlayers: "",
  lotSaveChecklist: true,
});

/**
 * Una carta de Pokémon no se describe como una deportiva: no hay jugador sino
 * el Pokémon, la colección es la expansión, y lo que en deportes es el insert
 * y la paralela acá es la rareza y la variante. Son los mismos campos con otro
 * nombre, así que cambian solo los carteles del formulario.
 */
export const esPokemon = (sport: string) => sport.trim().toLowerCase().startsWith("pok");
const esMarvel = (sport: string) => sport.trim().toLowerCase() === "marvel";

// Idiomas en los que sale una carta de Pokémon.
export const IDIOMAS_POKEMON = [
  "Inglés",
  "Japonés",
  "Chino simplificado",
  "Chino tradicional",
  "Coreano",
  "Español",
  "Francés",
  "Alemán",
  "Italiano",
  "Portugués",
  "Indonesio",
  "Tailandés",
];

export const etiquetasDe = (sport: string) =>
  esPokemon(sport)
    ? {
        player: "Pokémon",
        set: "Expansión",
        cardNumber: "N° 12/103",
        insertName: "Rareza",
        parallel: "Variante",
        ayudaNumero: "Número impreso en la carta, como 12/103",
        ayudaInsert: "Rareza de la carta. Vacío = carta base",
        ayudaParalela: "Variante: Reverse Holo, Holo, Poké Ball... (opcional)",
      }
    : {
        // En Marvel no hay jugador sino personaje; el resto es igual.
        player: esMarvel(sport) ? "Personaje" : "Nombre jugador",
        set: "Colección",
        cardNumber: "",
        insertName: "Insert (vacío = Base)",
        parallel: "Paralela (opcional)",
        ayudaNumero: undefined,
        ayudaInsert: undefined,
        ayudaParalela: undefined,
      };

let nextCardUid = 1;
export const newCard = (base?: Partial<CardValues>): CardDraft => ({
  player: "",
  set: "",
  cardNumber: "",
  language: "",
  insertName: "",
  parallel: "",
  sport: "",
  ...base,
  uid: nextCardUid++,
});

/**
 * Las listas de sugerencias de una carta (jugadores, colecciones, inserts y
 * paralelas), cada una con un id que depende solo de qué lista es. Dos cartas
 * de la misma categoría y colección usan las mismas listas.
 */
export function listasDeCarta(card: Pick<CardValues, "sport" | "set">, opts: ChecklistOpts) {
  const ms = opts.findSet(card.set);
  const id = (tipo: string, clave: string) => `dl-${tipo}-${encodeURIComponent(clave.trim().toLowerCase())}`;
  return {
    jugadores: { id: id("jug", card.sport), options: () => opts.playerOptionsFor(card.sport) },
    colecciones: { id: id("set", card.sport), options: () => opts.setOptionsFor(card.sport) },
    inserts: { id: id("ins", ms ? ms.name : "*"), options: () => (ms ? ms.inserts : opts.allInserts) },
    paralelas: { id: id("par", ms ? ms.name : "*"), options: () => (ms ? ms.parallels : opts.allParallels) },
  };
}

export const firmaDeListas = (cards: Pick<CardValues, "sport" | "set">[]) => {
  const pares = new Map(cards.map((c) => [`${c.sport.trim().toLowerCase()}|${c.set.trim().toLowerCase()}`, [c.sport, c.set]]));
  return JSON.stringify([...pares.values()]);
};
