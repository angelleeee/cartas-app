-- AlterEnum
ALTER TYPE "ShipmentType" ADD VALUE 'DEPOSITO_COURIER';

-- AlterTable
ALTER TABLE "Shipment" ADD COLUMN     "sellerId" TEXT;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "Seller"("id") ON DELETE SET NULL ON UPDATE CASCADE;
