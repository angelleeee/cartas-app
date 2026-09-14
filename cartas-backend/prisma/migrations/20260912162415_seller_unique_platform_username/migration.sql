/*
  Warnings:

  - A unique constraint covering the columns `[platform,platformUsername]` on the table `Seller` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateIndex
CREATE UNIQUE INDEX "Seller_platform_platformUsername_key" ON "Seller"("platform", "platformUsername");
