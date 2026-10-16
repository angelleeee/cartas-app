-- CreateTable
CREATE TABLE "CustomerWish" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "player" TEXT NOT NULL,
    "set" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerWish_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerWish_customerId_idx" ON "CustomerWish"("customerId");

-- AddForeignKey
ALTER TABLE "CustomerWish" ADD CONSTRAINT "CustomerWish_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
