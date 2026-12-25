import type { Currency } from "./api/types";
import { CURRENCY_SYMBOL, montoExacto } from "./format";

/** Una línea del pedido: una carta suelta o un lote entero. */
export interface LineaAviso {
  nombre: string;
  // Colección/insert/paralela de la carta, o las cartas que trae el lote.
  detalle: string | null;
  monto: number;
  moneda: Currency;
}

export interface OpcionesAviso {
  lineas: LineaAviso[];
  saludo: string;
  // Quién le lleva el pedido al cliente (casi siempre Franco Delucchi).
  entrega: string;
  // Cuándo se lo lleva, como "2026-10-03". Vacío si todavía no hay fecha: en
  // ese caso el mensaje no la menciona.
  fecha: string;
  cierre: string;
  // Si va el detalle de cada carta debajo de su precio.
  conDetalle: boolean;
}

/** Subtotal por moneda: dólares y pesos se suman por separado, sin convertir. */
export function totalesPorMoneda(lineas: LineaAviso[]): [Currency, number][] {
  const acc = new Map<Currency, number>();
  for (const l of lineas) acc.set(l.moneda, (acc.get(l.moneda) ?? 0) + l.monto);
  return [...acc];
}

export const conMoneda = (monto: number, moneda: Currency) =>
  `${CURRENCY_SYMBOL[moneda]} ${montoExacto(monto)}`;

/** Buenos días hasta el mediodía, buenas tardes hasta las 8 de la noche. */
export function saludoDelMomento(ahora = new Date()): string {
  const hora = ahora.getHours();
  if (hora >= 6 && hora < 13) return "Buenos días";
  if (hora >= 13 && hora < 20) return "Buenas tardes";
  return "Buenas noches";
}

const primerNombre = (cliente: string) => cliente.trim().split(/\s+/)[0] ?? "";

// Saludos para el aviso; «Otra frase» va rotando entre ellos.
const SALUDOS = [
  (n: string, momento: string) => `¡${momento}${n}! 🙌 Mirá las joyitas que te llevás:`,
  (n: string) => `¡Holaaa${n}! 🔥 Ya te separé tus cartas, acá va el resumen:`,
  (n: string) => `¡Qué hacés${n}! 😎 Tremendas cartas te llevaste, mirá:`,
  (n: string) => `¡Buenas${n}! 📦✨ Tu pedido ya está tomando forma:`,
];
export const CANTIDAD_DE_SALUDOS = SALUDOS.length;

export function saludoPara(cliente: string, ahora = new Date(), variante = 0) {
  const nombre = primerNombre(cliente);
  return SALUDOS[variante % SALUDOS.length](nombre ? ` ${nombre}` : "", saludoDelMomento(ahora));
}
export const ENTREGA_DEFAULT = "Franco Delucchi";
export const CIERRE_DEFAULT = "¡Gracias por bancar siempre! Que las disfrutes 🤩";

/**
 * La fecha de entrega como se lee en el mensaje: "viernes 3/10". La fecha
 * viene del calendario en formato "2026-10-03", así que se lee en UTC para que
 * no se corra un día al pasarla a texto.
 */
export function fechaEntregaTexto(fecha: string): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  const dia = d.toLocaleDateString("es-AR", { weekday: "long", timeZone: "UTC" });
  const numero = d.toLocaleDateString("es-AR", { day: "numeric", month: "numeric", timeZone: "UTC" });
  return `${dia} ${numero}`;
}

/** "🚚 Te lo entrega Franco Delucchi el viernes 3/10", con lo que haya cargado. */
function lineaEntrega(entrega: string, fecha: string): string {
  const quien = entrega.trim();
  const texto = fecha ? fechaEntregaTexto(fecha) : "";
  const cuando = texto ? ` el ${texto}` : "";
  if (quien) return `🚚 Te lo entrega ${quien}${cuando}.`;
  return cuando ? `🚚 Se entrega${cuando}.` : "";
}

/**
 * Arma el texto que se manda por WhatsApp: el listado de cartas con su precio,
 * el total, y quién lo entrega y cuándo. Es solo el punto de partida — en el
 * modal se puede editar antes de mandarlo.
 */
export function armarMensaje({
  lineas,
  saludo,
  entrega,
  fecha,
  cierre,
  conDetalle,
}: OpcionesAviso): string {
  // Cada carta en un renglón: jugador, datos de la carta y el precio al final,
  // que es lo que el cliente va a ir sumando mientras lee.
  const items = lineas.map((l, i) => {
    const datos = conDetalle && l.detalle ? ` · ${l.detalle}` : "";
    // Los asteriscos son negrita en WhatsApp.
    return `🃏 ${i + 1}. *${l.nombre}*${datos} — ${conMoneda(l.monto, l.moneda)}`;
  });

  const total = totalesPorMoneda(lineas)
    .map(([moneda, monto]) => conMoneda(monto, moneda))
    .join(" + ");

  return [
    saludo.trim(),
    items.join("\n"),
    `💰 *Total: ${total}*`,
    lineaEntrega(entrega, fecha),
    cierre.trim(),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** País al que se le puede mandar un WhatsApp, con su código telefónico. */
export interface Pais {
  nombre: string;
  codigo: string;
}

/**
 * Los países de los clientes. Argentina primero porque es de donde son casi
 * todos; después la región y los destinos más habituales. Agregar uno es
 * sumarlo a esta lista: el resto (selector, separado y armado del número) sale
 * solo.
 */
export const PAISES: Pais[] = [
  { nombre: "Argentina", codigo: "54" },
  { nombre: "Uruguay", codigo: "598" },
  { nombre: "Chile", codigo: "56" },
  { nombre: "Brasil", codigo: "55" },
  { nombre: "Paraguay", codigo: "595" },
  { nombre: "Bolivia", codigo: "591" },
  { nombre: "Perú", codigo: "51" },
  { nombre: "Colombia", codigo: "57" },
  { nombre: "Ecuador", codigo: "593" },
  { nombre: "Venezuela", codigo: "58" },
  { nombre: "México", codigo: "52" },
  { nombre: "EE.UU. y Canadá", codigo: "1" },
  { nombre: "España", codigo: "34" },
  { nombre: "Italia", codigo: "39" },
  { nombre: "Portugal", codigo: "351" },
  { nombre: "Reino Unido", codigo: "44" },
  { nombre: "Alemania", codigo: "49" },
  { nombre: "Francia", codigo: "33" },
];

/** El país que se asume cuando el contacto no dice de dónde es. */
export const PAIS_DEFAULT = "54";

// De más largo a más corto: así "598" (Uruguay) gana sobre un código de dos
// dígitos que empiece igual, y no se corta el número por la mitad.
const CODIGOS = [...new Set(PAISES.map((p) => p.codigo))].sort((a, b) => b.length - a.length);

export const paisDe = (codigo: string) => PAISES.find((p) => p.codigo === codigo) ?? null;

/**
 * De dónde es el número y qué queda del lado nacional. El código de país está
 * puesto cuando se escribió con + o con 00; si no, se asume el de Argentina.
 */
function separarCodigoPais(bruto: string, digitos: string): { codigo: string; nacional: string } {
  const explicito = bruto.trim().startsWith("+") || bruto.replace(/[^\d]/g, "").startsWith("00");
  // Los contactos cargados antes de que existiera el selector quedaron sin +,
  // algunos ya con el 54 adelante: uno largo que arranca con 54 es uno de esos.
  const argentinoViejo = digitos.startsWith(PAIS_DEFAULT) && digitos.length > 10;

  if (!explicito && !argentinoViejo) return { codigo: PAIS_DEFAULT, nacional: digitos };

  const codigo = CODIGOS.find((c) => digitos.startsWith(c));
  // País que no está en la lista: se respeta tal cual lo que se escribió.
  return codigo ? { codigo, nacional: digitos.slice(codigo.length) } : { codigo: "", nacional: digitos };
}

/**
 * El número argentino como lo pide WhatsApp. El 9 de celular se saca y se
 * vuelve a poner al final, así el resto de la limpieza siempre trabaja sobre el
 * número tal como se marca dentro del país.
 */
function celularArgentino(nacional: string): string {
  const sinNueve = nacional.startsWith("9") ? nacional.slice(1) : nacional;
  // El 15 se saca solo si sobran dígitos: un número argentino son 10 (área +
  // abonado), así que con 11 o más el 15 está de más. Sin esa condición se le
  // comía el "15" a números que lo tienen de verdad, como los 351 5xx xxxx de
  // Córdoba.
  const con15 = sinNueve.length > 10 ? sinNueve.match(/^(\d{2,4})15(\d{6,8})$/) : null;
  return `9${con15 ? con15[1] + con15[2] : sinNueve}`;
}

/**
 * Pasa el contacto anotado del cliente al formato que pide WhatsApp: solo
 * dígitos y con código de país. Un contacto escrito con + o con 00 se toma tal
 * como está; si no dice de dónde es, se asume Argentina, y ahí entiende las
 * formas en que se escribe un teléfono acá (011 15 1234-5678, 11 1234 5678).
 * Devuelve null si el contacto no parece un teléfono — un @usuario de
 * Instagram, por ejemplo.
 *
 * No adivina el área ni valida el número: si sale algo raro, el modal lo
 * muestra en un campo editable para corregirlo a mano antes de mandar.
 */
export function telefonoWhatsapp(contacto: string | null | undefined): string | null {
  const bruto = contacto ?? "";
  const digitos = bruto.replace(/\D/g, "").replace(/^00/, "");
  if (!digitos) return null;

  const { codigo, nacional } = separarCodigoPais(bruto, digitos);
  // El 0 de larga distancia no va en el número internacional.
  let numero = codigo ? nacional.replace(/^0/, "") : nacional;
  if (codigo === PAIS_DEFAULT) numero = celularArgentino(numero);
  return numero.length >= 6 ? `${codigo}${numero}` : null;
}

/**
 * Separa el contacto guardado en país y número, para mostrarlo en el selector
 * y el campo de al lado. Lo que no es un teléfono (un @usuario de Instagram)
 * queda entero en el número. El código es null cuando el contacto no dice de
 * qué país es: qué mostrar en ese caso lo decide el campo.
 */
export function separarContacto(contacto: string | null | undefined): {
  codigo: string | null;
  numero: string;
} {
  const bruto = (contacto ?? "").trim();
  if (!bruto.startsWith("+")) return { codigo: null, numero: bruto };

  const digitos = bruto.replace(/\D/g, "");
  const codigo = CODIGOS.find((c) => digitos.startsWith(c));
  if (!codigo) return { codigo: null, numero: bruto };
  // Se corta después del código respetando cómo está escrito el resto.
  return { codigo, numero: bruto.slice(1).replace(codigo, "").trim() };
}

/**
 * Vuelve a armar el contacto con el código de país adelante, que es como se
 * guarda. Lo que no es un teléfono se deja tal cual: ponerle un +54 a un
 * @usuario de Instagram no tendría sentido.
 */
export function unirContacto(codigo: string, numero: string): string {
  const n = numero.trim();
  if (!n || n.startsWith("+")) return n;
  if (n.replace(/\D/g, "").length < 6) return n;
  return `+${codigo} ${n}`;
}

/**
 * Link al chat del cliente con el mensaje ya cargado, listo para revisar y
 * enviar. Usa el esquema whatsapp:, que abre la aplicación de WhatsApp
 * instalada en la compu: así no se abre ninguna pestaña del navegador, que era
 * lo que pasaba con wa.me y con web.whatsapp.com.
 */
export const linkWhatsapp = (telefono: string, mensaje: string) =>
  `whatsapp://send?phone=${telefono.replace(/\D/g, "")}&text=${encodeURIComponent(mensaje)}`;

/** Igual que linkWhatsapp pero sin chat: WhatsApp pregunta a quién mandarlo. */
export const linkWhatsappSinChat = (mensaje: string) => `whatsapp://send?text=${encodeURIComponent(mensaje)}`;
