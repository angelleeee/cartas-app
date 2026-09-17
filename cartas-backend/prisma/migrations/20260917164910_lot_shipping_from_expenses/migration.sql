/*
  Warnings:

  - You are about to drop the column `purchaseId` on the `Expense` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "Expense" DROP CONSTRAINT "Expense_purchaseId_fkey";

-- AlterTable
ALTER TABLE "Expense" DROP COLUMN "purchaseId";
