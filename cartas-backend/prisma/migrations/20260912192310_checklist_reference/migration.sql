-- CreateTable
CREATE TABLE "CardSet" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sport" TEXT,
    "year" TEXT,
    "brand" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CardSet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardInsert" (
    "id" TEXT NOT NULL,
    "setId" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "CardInsert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardParallel" (
    "id" TEXT NOT NULL,
    "setId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "numbered" TEXT,

    CONSTRAINT "CardParallel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CardSet_name_key" ON "CardSet"("name");

-- CreateIndex
CREATE INDEX "CardSet_sport_idx" ON "CardSet"("sport");

-- CreateIndex
CREATE UNIQUE INDEX "CardInsert_setId_name_key" ON "CardInsert"("setId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "CardParallel_setId_name_key" ON "CardParallel"("setId", "name");

-- AddForeignKey
ALTER TABLE "CardInsert" ADD CONSTRAINT "CardInsert_setId_fkey" FOREIGN KEY ("setId") REFERENCES "CardSet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardParallel" ADD CONSTRAINT "CardParallel_setId_fkey" FOREIGN KEY ("setId") REFERENCES "CardSet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
