import { httpError } from "../middleware/errorHandler";

/**
 * Exportación a Google Sheets a través de un Apps Script publicado como
 * aplicación web con la cuenta de Google del negocio (código en
 * google-apps-script/Exportar.gs). Cada exportación queda como una planilla
 * propia en la carpeta "Cartas - Exportaciones" del Drive.
 *
 * Se usa Apps Script y no una cuenta de servicio porque una cuenta de servicio
 * no tiene espacio en Drive: Google no la deja crear planillas.
 *
 * Configuración (en el .env):
 *  - GOOGLE_SCRIPT_URL: la URL de la aplicación web (termina en /exec). Es
 *    larga y al azar, y hace de secreto: quien la tenga puede crear planillas
 *    en esa carpeta, así que no se comparte.
 */

export function estadoSheets() {
  return { configurado: !!process.env.GOOGLE_SCRIPT_URL?.trim() };
}

export type Celda = string | number | null;

/**
 * Crea (o, si ya existe una con ese nombre, reemplaza) la planilla `nombre`
 * con `filas`; la primera fila es el encabezado.
 */
export async function crearPlanilla(nombre: string, filas: Celda[][]): Promise<{ url: string }> {
  const url = process.env.GOOGLE_SCRIPT_URL?.trim();
  if (!url) {
    throw httpError(400, "Falta configurar Google Sheets: completá GOOGLE_SCRIPT_URL en el .env de la API.");
  }

  let data: { url?: string; error?: string };
  try {
    // Apps Script responde con una redirección a la respuesta real; fetch la
    // sigue sola.
    const res = await fetch(url, { method: "POST", body: JSON.stringify({ nombre, filas }) });
    const texto = await res.text();
    try {
      data = JSON.parse(texto);
    } catch {
      console.error(res.status, texto.slice(0, 500));
      throw httpError(
        502,
        "Google no respondió como se esperaba: revisá que GOOGLE_SCRIPT_URL sea la URL de la aplicación web (termina en /exec) y que esté publicada para \"Cualquier usuario\"."
      );
    }
  } catch (err: any) {
    if (err?.statusCode) throw err;
    console.error(err);
    throw httpError(502, "No se pudo conectar con Google. Revisá la conexión a internet.");
  }

  if (data.error) throw httpError(502, data.error);
  if (!data.url) throw httpError(502, "Google no devolvió el link de la planilla.");
  return { url: data.url };
}
