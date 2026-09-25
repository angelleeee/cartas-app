-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "lotInsert" TEXT,
ADD COLUMN     "lotParallel" TEXT,
ADD COLUMN     "lotSet" TEXT,
ADD COLUMN     "lotSport" TEXT;

-- CreateTable
CREATE TABLE "ChecklistCard" (
    "id" TEXT NOT NULL,
    "setId" TEXT NOT NULL,
    "insertName" TEXT NOT NULL DEFAULT 'Base',
    "number" TEXT NOT NULL DEFAULT '',
    "player" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChecklistCard_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChecklistCard_setId_insertName_idx" ON "ChecklistCard"("setId", "insertName");

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistCard_setId_insertName_number_player_key" ON "ChecklistCard"("setId", "insertName", "number", "player");

-- AddForeignKey
ALTER TABLE "ChecklistCard" ADD CONSTRAINT "ChecklistCard_setId_fkey" FOREIGN KEY ("setId") REFERENCES "CardSet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
