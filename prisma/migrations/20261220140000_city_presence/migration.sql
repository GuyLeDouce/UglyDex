CREATE TABLE "CityPresence" (
 "alias" VARCHAR(16) PRIMARY KEY,
 "collectorId" UUID NOT NULL UNIQUE REFERENCES "Collector"("id") ON DELETE CASCADE,
 "seen" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "position" JSONB NOT NULL
);
CREATE INDEX "CityPresence_seen_idx" ON "CityPresence"("seen");
