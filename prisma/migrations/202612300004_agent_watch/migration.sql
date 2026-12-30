ALTER TABLE "AgentJob" ADD COLUMN "gasWei" TEXT, ADD COLUMN "priorHash" TEXT,
 ADD COLUMN "checkpoint" TIMESTAMP(3), ADD COLUMN "watch" TEXT, ADD COLUMN "strategy" TEXT;
CREATE INDEX "AgentJob_checkpoint_idx" ON "AgentJob"("checkpoint");
