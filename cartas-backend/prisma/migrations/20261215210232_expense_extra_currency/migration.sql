-- AlterTable
ALTER TABLE "ExpenseExtra" ADD COLUMN     "currency" "Currency",
ADD COLUMN     "exchangeRate" DECIMAL(20,12);
