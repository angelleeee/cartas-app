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
