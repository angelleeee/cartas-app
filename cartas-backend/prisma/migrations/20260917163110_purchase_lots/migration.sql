-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "purchaseId" TEXT;

-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "isLot" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lotExpectedQty" INTEGER,
ADD COLUMN     "lotName" TEXT,
ADD COLUMN     "lotTotalOriginal" DECIMAL(14,4);

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
