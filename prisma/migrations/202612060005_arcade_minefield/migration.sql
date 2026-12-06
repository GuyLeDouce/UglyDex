CREATE TABLE "ArcadeMinefieldSettings" (
  "key" VARCHAR(20) PRIMARY KEY,
  "settings" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE "ArcadeMinefieldRound" (
  "id" UUID PRIMARY KEY,
  "ownerId" VARCHAR(20) NOT NULL,
  "practice" BOOLEAN NOT NULL,
  "entryUnits" BIGINT NOT NULL CHECK ("entryUnits" > 0),
  "hazards" INTEGER NOT NULL CHECK ("hazards" BETWEEN 1 AND 12),
  "targetBps" INTEGER NOT NULL CHECK ("targetBps" BETWEEN 5000 AND 10000),
  "maxAwardUnits" BIGINT NOT NULL CHECK ("maxAwardUnits" BETWEEN 0 AND 10000000000),
  "awardUnits" BIGINT NOT NULL DEFAULT 0 CHECK ("awardUnits" BETWEEN 0 AND "maxAwardUnits"),
  "status" VARCHAR(16) NOT NULL CHECK ("status" IN ('ACTIVE', 'HAZARD', 'CASHED_OUT', 'CLEARED', 'LEFT')),
  "hits" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
  "safe" INTEGER NOT NULL DEFAULT 0 CHECK ("safe" BETWEEN 0 AND 25 - "hazards"),
  "board" JSONB NOT NULL,
  "commitment" VARCHAR(64) NOT NULL,
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (("status" = 'ACTIVE') = ("closedAt" IS NULL))
);

CREATE INDEX "ArcadeMinefieldRound_ownerId_practice_createdAt_idx"
  ON "ArcadeMinefieldRound"("ownerId", "practice", "createdAt");

CREATE UNIQUE INDEX "ArcadeMinefieldRound_active_owner_mode_key"
  ON "ArcadeMinefieldRound"("ownerId", "practice") WHERE "closedAt" IS NULL;

ALTER TABLE "ArcadePracticeEntry"
  DROP CONSTRAINT "ArcadePracticeEntry_kind_check",
  ADD CONSTRAINT "ArcadePracticeEntry_kind_check"
    CHECK ("kind" IN ('FUND', 'SPIN', 'MINE_ENTRY', 'MINE_PAY'));
