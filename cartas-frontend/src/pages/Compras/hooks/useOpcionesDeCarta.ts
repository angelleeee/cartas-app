import { useEffect, useMemo, useState } from "react";
import { api } from "../../../api/client";
import type { CardSetRef, ChecklistOpts } from "../tipos";

/**
 * Las sugerencias de los campos de una carta, armadas con las colecciones del
 * checklist y los jugadores ya cargados.
 */
export function useOpcionesDeCarta(sets: CardSetRef[], playersRef: { player: string | null; sport: string | null }[]): ChecklistOpts {
  const findSet = (name: string) => sets.find((s) => s.name.toLowerCase() === name.trim().toLowerCase());
  // Colección: si hay un deporte elegido, se filtran las colecciones de ese
  // deporte; si no, se muestran todas.
  const setOptionsFor = (sport: string) => {
    const sp = sport.trim().toLowerCase();
    const list = sp ? sets.filter((s) => (s.sport ?? "").toLowerCase() === sp) : sets;
    return list.map((s) => s.name);
  };
  // Insert/Paralela: si la colección elegida existe en el checklist, se
  // muestran SOLO sus inserts/paralelas; si es nueva, se sugiere la unión
  // global para no dejar el selector vacío.
  const allInserts = useMemo(() => [...new Set(sets.flatMap((s) => s.inserts))].sort(), [sets]);
  const allParallels = useMemo(() => [...new Set(sets.flatMap((s) => s.parallels))].sort(), [sets]);

  // Jugador: se sugieren los que ya se cargaron alguna vez, para no volver a
  // tipear (y de paso escribirlos siempre igual). Vienen de /purchases/players,
  // que los trae de TODAS las compras: antes salían de tener todas las compras
  // en pantalla, y al pedir solo el mes la lista se habría achicado al mes.
  const playersBySport = useMemo(() => {
    const todos = new Set<string>();
    const porDeporte = new Map<string, Set<string>>();
    for (const { player, sport } of playersRef) {
      const name = player?.trim();
      if (!name) continue; // accesorios y lotes sin detalle
      todos.add(name);
      const sp = (sport ?? "").trim().toLowerCase();
      if (!sp) continue;
      if (!porDeporte.has(sp)) porDeporte.set(sp, new Set());
      porDeporte.get(sp)!.add(name);
    }
    const ordenar = (set: Set<string>) => [...set].sort((a, b) => a.localeCompare(b, "es"));
    return { todos: ordenar(todos), porDeporte: new Map([...porDeporte].map(([k, v]) => [k, ordenar(v)])) };
  }, [playersRef]);

  // Con una categoría elegida se muestran solo sus jugadores; si esa categoría
  // todavía no tiene ninguno (o la carta está mal etiquetada), se cae a la
  // lista completa para no esconder un nombre que sí existe.
  const playerOptionsFor = (sport: string) => {
    const sp = sport.trim().toLowerCase();
    const delDeporte = sp ? playersBySport.porDeporte.get(sp) : undefined;
    return delDeporte?.length ? delDeporte : playersBySport.todos;
  };

  return { setOptionsFor, playerOptionsFor, findSet, allInserts, allParallels };
}

/** Las sugerencias de una carta para usar fuera de Compras: trae lo que necesitan. */
export function useSugerenciasDeCarta(): ChecklistOpts {
  const [sets, setSets] = useState<CardSetRef[]>([]);
  const [players, setPlayers] = useState<{ player: string | null; sport: string | null }[]>([]);
  useEffect(() => {
    api.get<CardSetRef[]>("/checklists/sets").then(setSets).catch(() => undefined);
    api
      .get<{ player: string | null; sport: string | null }[]>("/purchases/players")
      .then(setPlayers)
      .catch(() => undefined);
  }, []);
  return useOpcionesDeCarta(sets, players);
}
