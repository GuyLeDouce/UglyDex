ALTER TABLE "ArcadeMawPilotWallet"
  DROP CONSTRAINT "ArcadeMawPilotWallet_initialBackingUnits_check",
  ADD CONSTRAINT "ArcadeMawPilotWallet_initialBackingUnits_check" CHECK (
    (
      "fundingReference" = 'holder:' || "ownerId"
      AND "ownerId" ~ '^[0-9]{17,20}$'
      AND "initialBackingUnits" = 0
    ) OR (
      "fundingReference" NOT LIKE 'holder:%'
      AND "initialBackingUnits" BETWEEN 1000 AND 10000000000
    )
  );
