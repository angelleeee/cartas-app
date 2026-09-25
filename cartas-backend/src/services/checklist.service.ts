import { Prisma } from "@prisma/client";

/**
 * Registra (upsert) en el checklist de referencia la colección, insert y
 * paralela de una carta. Se llama al cargar cada compra, así el checklist
 * se autocompleta con el uso real. Estilo Beckett: insert y paralela
 * cuelgan de una colección (set).
 *
 * Sin colección no hay dónde colgar el insert/paralela, así que se ignora.
 * Recibe un TransactionClient para poder correr dentro de la transacción
 * de la compra.
 */
export async function registerCardChecklist(
  tx: Prisma.TransactionClient,
  data: {
    sport?: string | null;
    set?: string | null;
    insertName?: string | null;
    parallel?: string | null;
    brand?: string | null;
    year?: string | null;
  }
) {
  const setName = data.set?.trim();
  if (!setName) return null;

  const setRow = await tx.cardSet.upsert({
    where: { name: setName },
    update: {
      sport: data.sport?.trim() || undefined,
      brand: data.brand?.trim() || undefined,
      year: data.year?.trim() || undefined,
    },
    create: {
      name: setName,
      sport: data.sport?.trim() || null,
      brand: data.brand?.trim() || null,
      year: data.year?.trim() || null,
    },
  });

  const insertName = data.insertName?.trim();
  if (insertName) {
    await tx.cardInsert.upsert({
      where: { setId_name: { setId: setRow.id, name: insertName } },
      update: {},
      create: { setId: setRow.id, name: insertName },
    });
  }

  const parallel = data.parallel?.trim();
  if (parallel) {
    await tx.cardParallel.upsert({
      where: { setId_name: { setId: setRow.id, name: parallel } },
      update: {},
      create: { setId: setRow.id, name: parallel },
    });
  }

  return setRow;
}

/**
 * Guarda (o completa) la lista de cartas de un set: sus bases o las de uno de
 * sus inserts. Es idempotente, así que volver a comprar el mismo set no
 * duplica nada y puede agregar las que falten. Devuelve cuántas quedaron.
 */
export async function guardarChecklistDelSet(
  tx: Prisma.TransactionClient,
  setName: string,
  insertName: string,
  cards: { player: string; number?: string }[]
) {
  const nombre = setName.trim();
  if (!nombre) return 0;
  const insert = insertName.trim() || "Base";

  const setRow = await tx.cardSet.upsert({
    where: { name: nombre },
    update: {},
    create: { name: nombre },
  });

  // Se limpia la lista antes de guardarla: una lista pegada suele traer
  // repetidos y espacios de más.
  const limpias = new Map<string, { player: string; number: string }>();
  for (const c of cards) {
    const player = c.player?.trim();
    if (!player) continue;
    const number = c.number?.trim() ?? "";
    limpias.set(`${number}|${player.toLowerCase()}`, { player, number });
  }

  for (const c of limpias.values()) {
    await tx.checklistCard.upsert({
      where: {
        setId_insertName_number_player: {
          setId: setRow.id,
          insertName: insert,
          number: c.number,
          player: c.player,
        },
      },
      update: {},
      create: { setId: setRow.id, insertName: insert, number: c.number, player: c.player },
    });
  }

  return tx.checklistCard.count({ where: { setId: setRow.id, insertName: insert } });
}
