-- CreateTable
CREATE TABLE "YuanExchange" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "contact" TEXT NOT NULL,
    "yuan" DECIMAL(14,4) NOT NULL,
    "unitsPerUsd" DECIMAL(14,6) NOT NULL,
    "pesos" DECIMAL(14,2),
    "blue" DECIMAL(14,4),
    "isInitial" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "YuanExchange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "YuanExchange_date_idx" ON "YuanExchange"("date");

