/**
 * Apps Script que recibe una exportación de la app de Cartas y la guarda como
 * una planilla propia en tu Drive (carpeta "Cartas - Exportaciones").
 *
 * Corre con TU cuenta: por eso puede crear planillas (una cuenta de servicio
 * no tiene espacio en Drive). Se publica como "Aplicación web" y la API le
 * manda las filas a su URL (GOOGLE_SCRIPT_URL del .env). Esa URL es larga y
 * al azar: es la que hace de secreto, no hay que compartirla.
 *
 * Si ya existe una planilla con el mismo nombre en la carpeta (el mismo mes
 * exportado antes), se reemplaza su contenido en vez de crear otra.
 */

const CARPETA = "Cartas - Exportaciones";

function doPost(e) {
  const body = JSON.parse(e.postData.contents);

  const nombre = String(body.nombre);
  const filas = body.filas;
  const carpeta = carpetaDeExportaciones();

  const existentes = carpeta.getFilesByName(nombre);
  let ss;
  if (existentes.hasNext()) {
    ss = SpreadsheetApp.open(existentes.next());
  } else {
    ss = SpreadsheetApp.create(nombre);
    DriveApp.getFileById(ss.getId()).moveTo(carpeta);
  }

  const hoja = ss.getSheets()[0];
  hoja.clear();
  hoja.setName("Inventario");
  const columnas = filas[0].length;
  if (hoja.getMaxColumns() < columnas) hoja.insertColumnsAfter(hoja.getMaxColumns(), columnas - hoja.getMaxColumns());

  // Las columnas de texto van con formato texto: si no, una numeración "1/1"
  // o "5/10" se convierte en fecha.
  if (filas.length > 1) {
    for (let c = 0; c < columnas; c++) {
      const soloNumeros = filas.slice(1).every((f) => f[c] === "" || f[c] === null || typeof f[c] === "number");
      if (!soloNumeros) hoja.getRange(2, c + 1, filas.length - 1, 1).setNumberFormat("@");
    }
  }
  hoja.getRange(1, 1, filas.length, columnas).setValues(filas.map((f) => f.map((v) => (v === null ? "" : v))));
  hoja.getRange(1, 1, 1, columnas).setFontWeight("bold");
  hoja.setFrozenRows(1);
  hoja.autoResizeColumns(1, columnas);

  return responder({ url: ss.getUrl(), nombre: nombre });
}

function carpetaDeExportaciones() {
  const it = DriveApp.getFoldersByName(CARPETA);
  return it.hasNext() ? it.next() : DriveApp.createFolder(CARPETA);
}

function responder(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
