/** Los datos con los que se carga una carta, comprada o de regalo. */
export interface CardInput {
  player: string;
  set: string;
  // Número impreso en la carta. En Pokémon es parte de su identidad ("12/103"):
  // dos Meowth del mismo set solo se distinguen por acá.
  cardNumber?: string;
  // Idioma de la edición (Pokémon: Inglés, Japonés, Chino...).
  language?: string;
  insertName?: string;
  parallel?: string;
  sport: string;
}

export const cardProductData = (c: CardInput) => ({
  name: c.player.trim(),
  player: c.player.trim(),
  sport: c.sport?.trim() || null,
  set: c.set?.trim() || null,
  cardNumber: c.cardNumber?.trim() || null,
  language: c.language?.trim() || null,
  // Sin insert = carta base.
  insertName: c.insertName?.trim() || "Base",
  parallel: c.parallel?.trim() || null,
});
