CREATE TABLE "ArcadePracticeWallet" (
  "ownerId" VARCHAR(20) PRIMARY KEY,
  "units" BIGINT NOT NULL DEFAULT 0 CHECK ("units" BETWEEN 0 AND 8000000000),
  "revision" INTEGER NOT NULL DEFAULT 0 CHECK ("revision" BETWEEN 0 AND 999999999),
  "gameState" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "ArcadePracticeEntry" (
  "ownerId" VARCHAR(20) NOT NULL,
  "revision" INTEGER NOT NULL,
  "kind" VARCHAR(12) NOT NULL CHECK ("kind" IN ('FUND', 'SPIN')),
  "stakeUnits" BIGINT NOT NULL CHECK ("stakeUnits" >= 0),
  "awardUnits" BIGINT NOT NULL CHECK ("awardUnits" >= 0),
  "balanceUnits" BIGINT NOT NULL CHECK ("balanceUnits" BETWEEN 0 AND 8000000000),
  "request" JSONB NOT NULL,
  "response" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ArcadePracticeEntry_pkey" PRIMARY KEY ("ownerId", "revision"),
  CONSTRAINT "ArcadePracticeEntry_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "ArcadePracticeWallet"("ownerId") ON DELETE RESTRICT ON UPDATE CASCADE
);
