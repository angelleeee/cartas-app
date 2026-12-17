import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { round4 } from "../services/currency.service";
import { Celda, crearPlanilla, estadoSheets } from "../services/sheets.service";

export const exportRouter = Router();

const STATUS_LABEL: Record<string, string> = {
  EN_TRANSITO_DEPOSITO: "En tránsito al depósito",
  EN_DEPOSITO: "En depósito",
  EN_TRANSITO_ARGENTINA: "En tránsito a Argentina",
  EN_ARGENTINA: "En Argentina",
  DISPONIBLE: "Disponible",
  RESERVADO: "Reservado",
  VENDIDO: "Vendido",
};

const TYPE_LABEL: Record<string, string> = { CARTA: "Carta", ACCESORIO: "Accesorio", GENERAL: "General" };

// Las fechas se guardan a medianoche UTC del día elegido (ver stats.routes).
const fecha = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
const num = (n: number) => round4(n);

const ENCABEZADO = [
  "Fecha de compra",
  "Vendedor",
  "Tipo",
  "Producto",
  "Categoría",
  "Año",
  "Marca",
  "Colección",
  "Jugador",
  "Equipo",
  "Número",
  "Insert",
  "Paralela",
  "Numeración",
  "Gradeada",
  "Lote",
  "Cantidad",
  "Estado",
  "Moneda de compra",
  "Precio unitario (moneda de compra)",
  "Precio unitario US$",
  "Envío US$",
  "Otros gastos US$",
  "Costo real unitario US$",
  "Venta",
  "Comprador",
  "Precio de venta",
  "Moneda de venta",
  "Precio de venta US$",
  "Ganancia US$",
  "Notas",
];

/**
 * Las cartas compradas en `month` (YYYY-MM), con su estado actual, su costo
 * real y su venta si la tiene. Una carta comprada más de una vez va al mes
 * de su primera compra, igual que en Estadísticas.
 */
async function filasDelMes(month: string): Promise<Celda[][]> {
  const [y, m] = month.split("-").map(Number);
  const desde = new Date(Date.UTC(y, m - 1, 1));
  const hasta = new Date(Date.UTC(y, m, 1));

  const products = await prisma.product.findMany({
    where: { purchaseItems: { some: { purchase: { date: { gte: desde, lt: hasta } } } } },
    include: {
      purchaseItems: {
        include: {
          purchase: {
            select: { date: true, currency: true, isLot: true, lotName: true, seller: { select: { name: true } } },
          },
        },
      },
      distributions: { select: { assignedCostUsd: true } },
      expenseDistributions: { select: { assignedCostUsd: true } },
      expenses: { where: { isPersonal: false }, select: { amountUsd: true } },
      saleItems: { include: { sale: { include: { customer: { select: { name: true } } } } } },
    },
  });

  const filas = products
    .map((p) => {
      const items = [...p.purchaseItems].sort((a, b) => a.purchase.date.getTime() - b.purchase.date.getTime());
      const primera = items[0];
      return { p, items, primera };
    })
    // Si la primera compra es de otro mes, la carta ya salió en ese mes.
    .filter(({ primera }) => primera.purchase.date >= desde && primera.purchase.date < hasta)
    .sort(
      (a, b) =>
        a.primera.purchase.date.getTime() - b.primera.purchase.date.getTime() ||
        (a.primera.purchase.seller.name ?? "").localeCompare(b.primera.purchase.seller.name ?? "") ||
        (a.p.player ?? a.p.name).localeCompare(b.p.player ?? b.p.name)
    )
    .map(({ p, items, primera }) => {
      // Mismo cálculo que calcularCostoReal, sin una consulta por carta.
      const cantidad = items.reduce((acc, i) => acc + i.quantity, 0) || 1;
      const compraUsd = items.reduce((acc, i) => acc + i.quantity * Number(i.unitPriceUsd), 0);
      const envioUsd =
        p.distributions.reduce((acc, d) => acc + Number(d.assignedCostUsd), 0) +
        p.expenseDistributions.reduce((acc, d) => acc + Number(d.assignedCostUsd), 0);
      const gastosUsd = p.expenses.reduce((acc, e) => acc + Number(e.amountUsd), 0);
      const costoUnitario = (compraUsd + envioUsd + gastosUsd) / cantidad;

      const venta = p.saleItems[0];
      // Una carta de varias unidades puede quedar en dos líneas de la misma
      // venta al cobrarla (ver precioPorUnidad): va el promedio por unidad.
      const lineas = venta ? p.saleItems.filter((i) => i.saleId === venta.saleId) : [];
      const unidadesVendidas = lineas.reduce((acc, i) => acc + i.quantity, 0) || 1;
      const porUnidad = (campo: "unitPriceUsd" | "profitUsd") =>
        lineas.reduce((acc, i) => acc + Number(i[campo]) * i.quantity, 0) / unidadesVendidas;
      const pagada = venta && venta.sale.status !== "PENDIENTE";
      const comprador = venta ? venta.sale.customer?.name ?? venta.sale.buyerName ?? "" : "";
      const gradeada = p.isGraded ? [p.gradingCompany, p.grade].filter(Boolean).join(" ") || "Sí" : "";

      return [
        fecha(primera.purchase.date),
        primera.purchase.seller.name,
        TYPE_LABEL[p.type] ?? p.type,
        p.name,
        p.sport,
        p.year,
        p.brand,
        p.set,
        p.player,
        p.team,
        p.cardNumber,
        p.insertName,
        p.parallel,
        p.serialNumber,
        gradeada,
        primera.purchase.isLot ? primera.purchase.lotName || "Sí" : "",
        cantidad,
        STATUS_LABEL[p.status] ?? p.status,
        primera.purchase.currency,
        num(Number(primera.unitPriceOriginal)),
        num(Number(primera.unitPriceUsd)),
        num(envioUsd / cantidad),
        num(gastosUsd / cantidad),
        num(costoUnitario),
        venta ? (pagada ? "Cobrada" : "Reservada (falta el pago)") : "",
        comprador,
        venta ? num(Number(venta.unitPriceOriginal)) : null,
        venta ? venta.sale.currency : null,
        pagada ? num(porUnidad("unitPriceUsd")) : null, // en una reserva todavía no se sabe
        pagada ? num(porUnidad("profitUsd")) : null,
        p.notes,
      ] as Celda[];
    });

  return [ENCABEZADO, ...filas];
}

/** GET /export/sheets -> si Google Sheets está configurado y con qué cuenta. */
exportRouter.get(
  "/sheets",
  asyncHandler(async (_req, res) => {
    res.json(estadoSheets());
  })
);

/**
 * POST /export/inventario { month: "YYYY-MM" } -> crea en Google Sheets la
 * planilla "Inventario cartas YYYY-MM" con las cartas compradas ese mes. Si ya
 * se había exportado ese mes, se reemplaza su contenido.
 */
exportRouter.post(
  "/inventario",
  asyncHandler(async (req, res) => {
    const month = String(req.body?.month ?? "");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw httpError(400, "Elegí un mes válido.");
    const filas = await filasDelMes(month);
    const nombre = `Inventario cartas ${month}`;
    const { url } = await crearPlanilla(nombre, filas);
    res.json({ nombre, cartas: filas.length - 1, url });
  })
);
