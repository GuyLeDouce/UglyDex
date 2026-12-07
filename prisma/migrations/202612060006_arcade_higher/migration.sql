CREATE TABLE "ArcadeHigherSettings" (
  "key" VARCHAR(20) PRIMARY KEY,
  "settings" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE "ArcadeHigherDeck" (
  "id" VARCHAR(64) PRIMARY KEY,
  "cards" JSONB NOT NULL
);

CREATE TABLE "ArcadeHigherRound" (
  "id" UUID PRIMARY KEY,
  "ownerId" VARCHAR(20) NOT NULL,
  "practice" BOOLEAN NOT NULL,
  "entryUnits" BIGINT NOT NULL CHECK ("entryUnits" > 0),
  "maxAwardUnits" BIGINT NOT NULL CHECK ("maxAwardUnits" BETWEEN 1 AND 10000000000),
  "awardUnits" BIGINT NOT NULL DEFAULT 0 CHECK ("awardUnits" BETWEEN 0 AND "maxAwardUnits"),
  "status" VARCHAR(16) NOT NULL CHECK ("status" IN ('ACTIVE', 'LOST', 'COLLECTED', 'LIMIT', 'LEFT')),
  "correct" INTEGER NOT NULL DEFAULT 0,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "encountered" INTEGER[] NOT NULL,
  "state" JSONB NOT NULL,
  "deckId" VARCHAR(64) NOT NULL REFERENCES "ArcadeHigherDeck"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMP(3),
  CHECK ("attempts" BETWEEN 0 AND 20 AND "correct" BETWEEN 0 AND "attempts"),
  CHECK (("status" = 'ACTIVE') = ("closedAt" IS NULL))
);
CREATE INDEX "ArcadeHigherRound_ownerId_practice_createdAt_idx"
  ON "ArcadeHigherRound"("ownerId", "practice", "createdAt");
CREATE UNIQUE INDEX "ArcadeHigherRound_active_owner_mode_key"
  ON "ArcadeHigherRound"("ownerId", "practice") WHERE "closedAt" IS NULL;

ALTER TABLE "ArcadePracticeEntry"
  DROP CONSTRAINT "ArcadePracticeEntry_kind_check",
  ADD CONSTRAINT "ArcadePracticeEntry_kind_check"
    CHECK ("kind" IN ('FUND', 'SPIN', 'MINE_ENTRY', 'MINE_PAY', 'HIGHER_ENTRY', 'HIGHER_PAY'));
