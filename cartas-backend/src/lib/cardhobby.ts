import { httpError } from "../middleware/errorHandler";

/**
 * El ID de CardHobby se puede cargar como número ("464532") o pegando el link
 * entero del perfil: se queda solo el número de `sellerId=`. Vacío = sin ID.
 */
export function normalizarCardhobbyId(valor: unknown): string | null {
  if (valor == null) return null;
  const texto = String(valor).trim();
  if (!texto) return null;
  const delLink = /[?&]sellerId=(\d+)/i.exec(texto);
  if (delLink) return delLink[1];
  if (/^\d+$/.test(texto)) return texto;
  throw httpError(400, "El ID de CardHobby tiene que ser un número o el link del perfil (con sellerId=...).");
}
