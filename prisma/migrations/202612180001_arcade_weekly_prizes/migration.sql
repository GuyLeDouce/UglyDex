CREATE TABLE "ArcadePrizeSchedule" (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  "nextReset" TIMESTAMPTZ(3) NOT NULL
);
-- Start with the first future Sunday evening. Never award historical seasons on installation.
INSERT INTO "ArcadePrizeSchedule" VALUES (1,
  (date_trunc('week', (now() AT TIME ZONE 'America/Toronto') + interval '4 hours')
    + interval '7 days' - interval '4 hours') AT TIME ZONE 'America/Toronto');

CREATE TABLE "ArcadeWeeklyPrize" (
  "resetAt" TIMESTAMPTZ(3) NOT NULL,
  game VARCHAR(8) NOT NULL CHECK (game IN ('quiz','maw','hunt','higher')),
  practice BOOLEAN NOT NULL,
  "ownerId" VARCHAR(20) NOT NULL,
  tied INTEGER NOT NULL CHECK (tied > 0),
  real BOOLEAN NOT NULL,
  destination VARCHAR(20) NOT NULL,
  "memberId" VARCHAR(24),
  units BIGINT NOT NULL CHECK (units >= 0 AND units <= CASE WHEN NOT practice THEN 200000 WHEN real THEN 50000 ELSE 16000 END),
  revision INTEGER,
  "paidAt" TIMESTAMPTZ(3),
  "retryAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  PRIMARY KEY ("resetAt",game,practice,"ownerId"),
  CHECK (real OR (practice AND destination = "ownerId")),
  CHECK (practice OR destination = "ownerId"),
  CHECK (("paidAt" IS NULL) = (revision IS NULL))
);
CREATE INDEX "ArcadeWeeklyPrize_paidAt_retryAt_idx" ON "ArcadeWeeklyPrize" ("paidAt","retryAt");
