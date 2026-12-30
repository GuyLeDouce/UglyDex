ALTER TABLE "AgentJob" ADD COLUMN "releasedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "AgentJob_live_nonce" ON "AgentJob" ("address", (("plan"->>'nonce')::integer))
 WHERE "status" IN ('armed','broadcasting','pending');
DROP INDEX "AgentJob_one_live";
