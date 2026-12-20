CREATE TABLE "CityLobby" (
 "id" INTEGER PRIMARY KEY,
 "state" JSONB NOT NULL DEFAULT '{}'::jsonb
);
INSERT INTO "CityLobby" ("id") VALUES (1);
