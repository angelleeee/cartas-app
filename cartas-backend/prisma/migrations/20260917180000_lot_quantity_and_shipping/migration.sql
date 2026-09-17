-- La cantidad del lote es la cantidad comprada (no las "esperadas"): se
-- renombra la columna conservando los datos.
ALTER TABLE "Purchase" RENAME COLUMN "lotExpectedQty" TO "lotQuantity";

-- Envío de Card Hobby que cubre un lote sin detalle entero.
CREATE TABLE "ExpenseLot" (
    "id" TEXT NOT NULL,
    "expenseId" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpenseLot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ExpenseLot_purchaseId_key" ON "ExpenseLot"("purchaseId");
CREATE INDEX "ExpenseLot_expenseId_idx" ON "ExpenseLot"("expenseId");

ALTER TABLE "ExpenseLot" ADD CONSTRAINT "ExpenseLot_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExpenseLot" ADD CONSTRAINT "ExpenseLot_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
