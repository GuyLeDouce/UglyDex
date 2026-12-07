CREATE TABLE "ArcadePracticeQuizRun" (
  "id" UUID PRIMARY KEY,
  "ownerId" VARCHAR(20) NOT NULL REFERENCES "ArcadePracticeWallet"("ownerId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "stakeUnits" BIGINT NOT NULL CHECK ("stakeUnits" > 0),
  "awardUnits" BIGINT NOT NULL DEFAULT 0 CHECK ("awardUnits" >= 0),
  "state" JSONB NOT NULL,
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ArcadePracticeQuizRun_ownerId_createdAt_idx"
  ON "ArcadePracticeQuizRun"("ownerId", "createdAt");
CREATE UNIQUE INDEX "ArcadePracticeQuizRun_active_owner_key"
  ON "ArcadePracticeQuizRun"("ownerId") WHERE "closedAt" IS NULL;
ALTER TABLE "ArcadePracticeEntry"
  DROP CONSTRAINT "ArcadePracticeEntry_kind_check",
  ADD CONSTRAINT "ArcadePracticeEntry_kind_check"
    CHECK ("kind" IN ('FUND', 'SPIN', 'MINE_ENTRY', 'MINE_PAY', 'HIGHER_ENTRY', 'HIGHER_PAY', 'QUIZ_ENTRY', 'QUIZ_PAY'));
