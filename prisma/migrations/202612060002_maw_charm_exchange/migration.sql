ALTER TABLE "ArcadeMawPilotWallet" ADD COLUMN "initialBackingUnits" BIGINT;
UPDATE "ArcadeMawPilotWallet" SET "initialBackingUnits" = "backingUnits";
ALTER TABLE "ArcadeMawPilotWallet"
  ALTER COLUMN "initialBackingUnits" SET NOT NULL,
  ADD CONSTRAINT "ArcadeMawPilotWallet_initialBackingUnits_check"
    CHECK ("initialBackingUnits" BETWEEN 1000 AND 10000000000);

CREATE TYPE "MawExchangeStatus" AS ENUM ('QUOTED', 'ARMED', 'CONFIRMED', 'REVIEW', 'REJECTED');

CREATE TABLE "ArcadeMawExchange" (
  "id" UUID PRIMARY KEY,
  "ownerId" VARCHAR(20) NOT NULL,
  "direction" VARCHAR(4) NOT NULL CHECK ("direction" IN ('BUY', 'SELL')),
  "amount" INTEGER NOT NULL CHECK ("amount" BETWEEN 1 AND 99999999),
  "revision" INTEGER NOT NULL CHECK ("revision" BETWEEN 0 AND 999999999),
  "release" VARCHAR(40) NOT NULL,
  "ownerBefore" VARCHAR(66) NOT NULL,
  "treasuryBefore" VARCHAR(66) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "armedAt" TIMESTAMP(3),
  "status" "MawExchangeStatus" NOT NULL DEFAULT 'QUOTED',
  "providerStatus" INTEGER,
  "responseId" VARCHAR(200),
  "dashboardReceipt" VARCHAR(24) UNIQUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ArcadeMawExchange_ownerId_fkey" FOREIGN KEY ("ownerId")
    REFERENCES "ArcadeMawPilotWallet"("ownerId") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "ArcadeMawExchange_ownerId_createdAt_idx" ON "ArcadeMawExchange"("ownerId", "createdAt");
CREATE UNIQUE INDEX "ArcadeMawExchange_pending_owner_key" ON "ArcadeMawExchange"("ownerId")
  WHERE "status" IN ('ARMED', 'REVIEW');
