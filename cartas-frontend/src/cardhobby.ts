/** Link al perfil de un vendedor en CardHobby (sus cartas en venta). */
export const linkCardhobby = (cardhobbyId: string) =>
  `https://www.cardhobby.com.cn/market/search?sellerId=${encodeURIComponent(cardhobbyId)}&statusType=Selling&sortingtype=1`;

/**
 * Lo que se escribe en «ID en CardHobby»: el número solo ("464532") o el link
 * entero del perfil, del que se saca el número de `sellerId=`.
 * Devuelve null si no se reconoce (y "" si está vacío).
 */
export function extraerCardhobbyId(texto: string): string | null {
  const t = texto.trim();
  if (!t) return "";
  const delLink = /[?&]sellerId=(\d+)/i.exec(t);
  if (delLink) return delLink[1];
  return /^\d+$/.test(t) ? t : null;
}
