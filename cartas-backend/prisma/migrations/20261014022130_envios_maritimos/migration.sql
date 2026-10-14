-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "shipmentId" TEXT;

-- AlterTable
ALTER TABLE "Shipment" ALTER COLUMN "shippingCost" SET DEFAULT 0;

-- CreateIndex
CREATE INDEX "Purchase_shipmentId_idx" ON "Purchase"("shipmentId");

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
