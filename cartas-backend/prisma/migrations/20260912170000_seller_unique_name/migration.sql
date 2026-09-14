-- DropIndex
DROP INDEX "Seller_platform_platformUsername_key";

-- CreateIndex
CREATE UNIQUE INDEX "Seller_name_key" ON "Seller"("name");
