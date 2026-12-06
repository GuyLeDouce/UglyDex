ALTER TABLE "ArcadeMawExchange" ADD COLUMN "authorizedAt" TIMESTAMP(3);
DROP INDEX "ArcadeMawExchange_pending_owner_key";
CREATE UNIQUE INDEX "ArcadeMawExchange_pending_owner_key" ON "ArcadeMawExchange"("ownerId")
  WHERE "status" IN ('ARMED', 'REVIEW') OR ("status" = 'QUOTED' AND "authorizedAt" IS NOT NULL);
