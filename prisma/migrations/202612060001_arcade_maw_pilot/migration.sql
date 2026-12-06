CREATE TABLE "ArcadeMawPilotWallet" (
  "ownerId" VARCHAR(20) PRIMARY KEY,
  "realmId" VARCHAR(24) NOT NULL,
  "currencyId" VARCHAR(24) NOT NULL,
  "memberId" VARCHAR(24) NOT NULL,
  "treasuryMemberId" VARCHAR(24) NOT NULL,
  "units" BIGINT NOT NULL CHECK ("units" >= 0),
  "backingUnits" BIGINT NOT NULL CHECK ("backingUnits" BETWEEN "units" AND 10000000000),
  "revision" INTEGER NOT NULL DEFAULT 0 CHECK ("revision" BETWEEN 0 AND 999999999),
  "fundingReference" VARCHAR(200) NOT NULL UNIQUE,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE "ArcadeMawPilotRound" (
  "ownerId" VARCHAR(20) NOT NULL,
  "requestId" UUID NOT NULL,
  "revision" INTEGER NOT NULL CHECK ("revision" BETWEEN 1 AND 999999999),
  "request" JSONB NOT NULL,
  "response" JSONB NOT NULL,
  "stakeUnits" BIGINT NOT NULL CHECK ("stakeUnits" > 0),
  "awardUnits" BIGINT NOT NULL CHECK ("awardUnits" >= 0),
  "balanceUnits" BIGINT NOT NULL CHECK ("balanceUnits" >= 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ArcadeMawPilotRound_pkey" PRIMARY KEY ("ownerId", "requestId"),
  CONSTRAINT "ArcadeMawPilotRound_ownerId_fkey" FOREIGN KEY ("ownerId")
    REFERENCES "ArcadeMawPilotWallet"("ownerId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ArcadeMawPilotRound_ownerId_revision_key" UNIQUE ("ownerId", "revision")
);
