/*
  Warnings:

  - You are about to drop the column `additionalAmount` on the `Expense` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Expense" DROP COLUMN "additionalAmount";

-- CreateTable
CREATE TABLE "ExpenseExtra" (
    "id" TEXT NOT NULL,
    "expenseId" TEXT NOT NULL,
    "description" TEXT,
    "amount" DECIMAL(14,4) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpenseExtra_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExpenseExtra_expenseId_idx" ON "ExpenseExtra"("expenseId");

-- AddForeignKey
ALTER TABLE "ExpenseExtra" ADD CONSTRAINT "ExpenseExtra_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE CASCADE ON UPDATE CASCADE;
