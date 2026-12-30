CREATE TABLE "AgentProfile" (
  "address" TEXT PRIMARY KEY, "actor" TEXT NOT NULL, "name" TEXT NOT NULL,
  "token" INTEGER, "enabled" BOOLEAN NOT NULL DEFAULT false, "ceiling" TEXT NOT NULL,
  "draft" JSONB, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "AgentJob" (
  "id" TEXT PRIMARY KEY, "actor" TEXT NOT NULL, "address" TEXT NOT NULL, "plan" JSONB NOT NULL,
  "sealed" TEXT, "txHash" TEXT NOT NULL, "status" TEXT NOT NULL, "note" TEXT NOT NULL,
  "starts" TIMESTAMP(3) NOT NULL, "expires" TIMESTAMP(3) NOT NULL, "nextCheck" TIMESTAMP(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "AgentJob_txHash_key" ON "AgentJob"("txHash");
CREATE INDEX "AgentJob_status_nextCheck_idx" ON "AgentJob"("status","nextCheck");
CREATE INDEX "AgentJob_address_createdAt_idx" ON "AgentJob"("address","createdAt");
CREATE UNIQUE INDEX "AgentJob_one_live" ON "AgentJob"("address") WHERE "status" IN ('armed','broadcasting','pending');
