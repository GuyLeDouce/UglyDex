CREATE TABLE "ArcadeQuizReserve" (
  "ownerId" VARCHAR(20) PRIMARY KEY REFERENCES "ArcadeMawPilotWallet"("ownerId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "initialUnits" BIGINT NOT NULL CHECK ("initialUnits" >= 1500),
  "units" BIGINT NOT NULL CHECK ("units" BETWEEN 0 AND 10000000000)
);

CREATE TABLE "ArcadeQuizRun" (
  "id" UUID PRIMARY KEY,
  "ownerId" VARCHAR(20) NOT NULL REFERENCES "ArcadeQuizReserve"("ownerId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "stakeUnits" BIGINT NOT NULL CHECK ("stakeUnits" > 0),
  "awardUnits" BIGINT NOT NULL DEFAULT 0 CHECK ("awardUnits" >= 0),
  "state" JSONB NOT NULL,
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "ArcadeQuizRun_ownerId_createdAt_idx" ON "ArcadeQuizRun"("ownerId", "createdAt");
CREATE UNIQUE INDEX "ArcadeQuizRun_active_owner_key" ON "ArcadeQuizRun"("ownerId") WHERE "closedAt" IS NULL;
