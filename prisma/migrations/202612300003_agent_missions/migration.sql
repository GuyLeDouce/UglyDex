ALTER TABLE "AgentProfile" ADD COLUMN "patch" TEXT NOT NULL DEFAULT 'Radar',
 ADD COLUMN "alertCollector" TEXT, ADD COLUMN "alertDiscord" TEXT,
 ADD COLUMN "alertSince" TIMESTAMP(3), ADD COLUMN "alertNote" TEXT;
ALTER TABLE "AgentJob" ADD COLUMN "noticeState" TEXT;
