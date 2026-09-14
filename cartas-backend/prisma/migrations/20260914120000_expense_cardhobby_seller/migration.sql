-- AlterEnum
ALTER TYPE "ExpenseCategory" ADD VALUE 'CARDHOBBY';

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "sellerId" TEXT;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "Seller"("id") ON DELETE SET NULL ON UPDATE CASCADE;
