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

export const saludoPara = (cliente: string) =>
  `¡Hola${cliente ? ` ${cliente}` : ""}! Te paso el detalle de tu pedido:`;

export const SALUDO_DEFAULT = saludoPara("");
export const ENTREGA_DEFAULT = "Franco Delucchi";
export const CIERRE_DEFAULT = "¡Gracias por la compra!";

/**
 * Arma el texto que se manda por WhatsApp: el listado de cartas con su precio,
 * el total y quién lo entrega. Es solo el punto de partida — en el modal se
 * puede editar antes de mandarlo.
 */
export function armarMensaje({ lineas, saludo, entrega, cierre, conDetalle }: OpcionesAviso): string {
  const items = lineas.map((l, i) => {
    const linea = `${i + 1}. ${l.nombre} — ${conMoneda(l.monto, l.moneda)}`;
    return conDetalle && l.detalle ? `${linea}\n   ${l.detalle}` : linea;
  });

  const total = totalesPorMoneda(lineas)
    .map(([moneda, monto]) => conMoneda(monto, moneda))
    .join(" + ");

  return [
    saludo.trim(),
    items.join("\n"),
    `Total: ${total}`,
    entrega.trim() ? `Te lo entrega ${entrega.trim()}.` : "",
    cierre.trim(),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Pasa el contacto anotado del cliente al formato que pide wa.me: solo dígitos
 * y con código de país. Entiende las formas en que se escribe un teléfono acá
 * (+54 9 11 1234-5678, 011 15 1234-5678, 11 1234 5678) y devuelve null si el
 * contacto no parece un teléfono — un @usuario de Instagram, por ejemplo.
 *
 * No adivina el área ni valida el número: si sale algo raro, el modal lo
 * muestra en un campo editable para corregirlo a mano antes de mandar.
 */
export function telefonoWhatsapp(contacto: string | null | undefined): string | null {
  const digitos = (contacto ?? "").replace(/\D/g, "").replace(/^00/, "");
  if (!digitos) return null;

  // Ya viene con código de país: al celular argentino le falta solo el 9.
  if (digitos.startsWith("54")) {
    const nacional = digitos.slice(2);
    return nacional.length >= 6 ? `54${nacional.startsWith("9") ? nacional : `9${nacional}`}` : null;
  }

  // Número nacional: ni el 0 de larga distancia ni el 15 del celular van en wa.me.
  let nacional = digitos.replace(/^0/, "");
  // El 15 se saca solo si sobran dígitos: un número argentino son 10 (área +
  // abonado), así que con 11 o más el 15 está de más. Sin esa condición se le
  // comía el "15" a números que lo tienen de verdad, como los 351 5xx xxxx de
  // Córdoba.
  const con15 = nacional.length > 10 ? nacional.match(/^(\d{2,4})15(\d{6,8})$/) : null;
  if (con15) nacional = con15[1] + con15[2];
  return nacional.length >= 6 ? `549${nacional}` : null;
}

/** Link de WhatsApp con el mensaje ya cargado, listo para revisar y enviar. */
export const linkWhatsapp = (telefono: string, mensaje: string) =>
  `https://wa.me/${telefono.replace(/\D/g, "")}?text=${encodeURIComponent(mensaje)}`;
