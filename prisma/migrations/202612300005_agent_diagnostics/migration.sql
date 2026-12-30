ALTER TABLE "AgentJob"
 ADD COLUMN "deliveries" JSONB NOT NULL DEFAULT '[]'::jsonb,
 ADD COLUMN "timing" JSONB;
