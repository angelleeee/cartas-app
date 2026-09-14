-- CreateEnum
CREATE TYPE "ProductType" AS ENUM ('CARTA', 'ACCESORIO', 'GENERAL');

-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('EN_TRANSITO_DEPOSITO', 'EN_DEPOSITO', 'EN_TRANSITO_ARGENTINA', 'EN_ARGENTINA', 'DISPONIBLE', 'RESERVADO', 'VENDIDO');

-- CreateEnum
CREATE TYPE "ShipmentType" AS ENUM ('DEPOSITO', 'INTERNACIONAL');

-- CreateEnum
CREATE TYPE "ShipmentMode" AS ENUM ('MARITIMO', 'AEREO', 'OTRO');

-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('PENDIENTE', 'EN_TRANSITO', 'RECIBIDO');

-- CreateEnum
CREATE TYPE "DistributionMethod" AS ENUM ('POR_VALOR', 'POR_PESO', 'POR_CANTIDAD', 'MANUAL');

-- CreateEnum
CREATE TYPE "Currency" AS ENUM ('USD', 'ARS', 'CNY');

-- CreateEnum
CREATE TYPE "ExpenseCategory" AS ENUM ('ENVIO_CHINA_ARGENTINA', 'ENVIO_DENTRO_CHINA', 'COURIER', 'ADUANA', 'IMPUESTOS', 'EMBALAJE', 'COMISIONES', 'PLATAFORMA', 'OTROS', 'USO_PERSONAL');

-- CreateEnum
CREATE TYPE "SaleChannel" AS ENUM ('INSTAGRAM', 'WHATSAPP', 'MERCADO_LIBRE', 'PRESENCIAL', 'OTRO');

-- CreateEnum
CREATE TYPE "PurchaseItemStatus" AS ENUM ('COMPRADO', 'PAGADO', 'ENVIADO_DEPOSITO', 'RECIBIDO_DEPOSITO', 'INCLUIDO_EN_ENVIO', 'ENVIADO_ARGENTINA', 'RECIBIDO_ARGENTINA', 'DISPONIBLE', 'VENDIDO');

-- CreateTable
CREATE TABLE "Seller" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "platformUsername" TEXT,
    "platform" TEXT,
    "country" TEXT,
    "contact" TEXT,
    "profileUrl" TEXT,
    "reputation" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Seller_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "type" "ProductType" NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "status" "ProductStatus" NOT NULL DEFAULT 'EN_TRANSITO_DEPOSITO',
    "location" TEXT,
    "notes" TEXT,
    "photoUrl" TEXT,
    "weightGrams" DECIMAL(10,2),
    "sport" TEXT,
    "year" TEXT,
    "brand" TEXT,
    "set" TEXT,
    "player" TEXT,
    "team" TEXT,
    "cardNumber" TEXT,
    "insertName" TEXT,
    "parallel" TEXT,
    "serialNumber" TEXT,
    "isSerialized" BOOLEAN,
    "isGraded" BOOLEAN,
    "gradingCompany" TEXT,
    "grade" TEXT,
    "condition" TEXT,
    "accessoryType" TEXT,
    "accessorySize" TEXT,
    "category" TEXT,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Purchase" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "orderId" TEXT,
    "date" TIMESTAMP(3) NOT NULL,
    "currency" "Currency" NOT NULL,
    "exchangeRate" DECIMAL(14,6) NOT NULL,
    "status" "PurchaseItemStatus" NOT NULL DEFAULT 'COMPRADO',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseItem" (
    "id" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPriceOriginal" DECIMAL(14,4) NOT NULL,
    "totalPriceOriginal" DECIMAL(14,4) NOT NULL,
    "unitPriceUsd" DECIMAL(14,4) NOT NULL,
    "status" "PurchaseItemStatus" NOT NULL DEFAULT 'COMPRADO',

    CONSTRAINT "PurchaseItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ABIERTO',
    "shipmentId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shipment" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "ShipmentType" NOT NULL,
    "mode" "ShipmentMode" NOT NULL DEFAULT 'OTRO',
    "departureDate" TIMESTAMP(3),
    "arrivalDate" TIMESTAMP(3),
    "courier" TEXT,
    "weightKg" DECIMAL(10,2),
    "volume" DECIMAL(10,2),
    "shippingCost" DECIMAL(14,4) NOT NULL,
    "currency" "Currency" NOT NULL DEFAULT 'USD',
    "exchangeRate" DECIMAL(14,6),
    "otherCosts" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "trackingNumber" TEXT,
    "status" "ShipmentStatus" NOT NULL DEFAULT 'PENDIENTE',
    "distributionMethod" "DistributionMethod" NOT NULL DEFAULT 'POR_CANTIDAD',
    "autoDistribute" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Shipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShipmentDistribution" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "method" "DistributionMethod" NOT NULL,
    "assignedCostUsd" DECIMAL(14,4) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShipmentDistribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "category" "ExpenseCategory" NOT NULL,
    "description" TEXT,
    "amount" DECIMAL(14,4) NOT NULL,
    "currency" "Currency" NOT NULL,
    "exchangeRate" DECIMAL(14,6),
    "amountUsd" DECIMAL(14,4) NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "isPersonal" BOOLEAN NOT NULL DEFAULT false,
    "orderId" TEXT,
    "shipmentId" TEXT,
    "productId" TEXT,
    "receiptUrl" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sale" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "customerId" TEXT,
    "currency" "Currency" NOT NULL,
    "exchangeRate" DECIMAL(14,6),
    "paymentMethod" TEXT,
    "channel" "SaleChannel" NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CONFIRMADA',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Sale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaleItem" (
    "id" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPriceOriginal" DECIMAL(14,4) NOT NULL,
    "unitPriceUsd" DECIMAL(14,4) NOT NULL,
    "costRealUsdSnapshot" DECIMAL(14,4) NOT NULL,
    "profitUsd" DECIMAL(14,4) NOT NULL,
    "marginPct" DECIMAL(6,2) NOT NULL,

    CONSTRAINT "SaleItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductHistory" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "event" TEXT NOT NULL,
    "detail" TEXT,

    CONSTRAINT "ProductHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExchangeRate" (
    "id" TEXT NOT NULL,
    "fromCurrency" "Currency" NOT NULL,
    "toCurrency" "Currency" NOT NULL DEFAULT 'USD',
    "rate" DECIMAL(14,6) NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExchangeRate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Product_type_status_idx" ON "Product"("type", "status");

-- CreateIndex
CREATE INDEX "Product_player_idx" ON "Product"("player");

-- CreateIndex
CREATE UNIQUE INDEX "Order_number_key" ON "Order"("number");

-- CreateIndex
CREATE UNIQUE INDEX "ShipmentDistribution_shipmentId_productId_key" ON "ShipmentDistribution"("shipmentId", "productId");

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "Seller"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentDistribution" ADD CONSTRAINT "ShipmentDistribution_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentDistribution" ADD CONSTRAINT "ShipmentDistribution_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductHistory" ADD CONSTRAINT "ProductHistory_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
