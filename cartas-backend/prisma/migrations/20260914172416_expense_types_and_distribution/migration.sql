-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ExpenseCategory" ADD VALUE 'ENVIO_MARITIMO';
ALTER TYPE "ExpenseCategory" ADD VALUE 'ENVIO_DEPOSITO_COURIER';
ALTER TYPE "ExpenseCategory" ADD VALUE 'PAGINA_AMARILLA';

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "additionalAmount" DECIMAL(14,4);

-- CreateTable
CREATE TABLE "ExpenseDistribution" (
    "id" TEXT NOT NULL,
    "expenseId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "assignedCostUsd" DECIMAL(14,4) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpenseDistribution_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseDistribution_expenseId_productId_key" ON "ExpenseDistribution"("expenseId", "productId");

-- AddForeignKey
ALTER TABLE "ExpenseDistribution" ADD CONSTRAINT "ExpenseDistribution_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseDistribution" ADD CONSTRAINT "ExpenseDistribution_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
