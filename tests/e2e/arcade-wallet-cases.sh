# usage: wallet-cases.sh  (needs arcade-prev-db, dev server on 8080, DRIP_* env in /tmp/ud-env.sh)
R=$(printf 'a%.0s' {1..24}); P=$(printf 'b%.0s' {1..24}); O=$(printf 'c%.0s' {1..24}); A=11111111-1111-1111-1111-111111111111; ID=99999999-9999-9999-9999-999999999999
Q="docker exec -i arcade-prev-db psql -U postgres -d prev -v ON_ERROR_STOP=1 -tA"
page(){ curl -s -H "Cookie: uglydex_session=admintoken" localhost:8080/arcade/wallet | sed 's/<!--[^>]*-->//g; s/<[^>]*>/ /g' | grep -o '[0-9.]* CHARM ·[^(]*\|Balance unavailable[^.]*' | head -1; }
snap(){ $Q -c "select md5(string_agg(t::text,'|')) from (select * from \"CharmBalance\" order by 1) t"; $Q -c "select md5(string_agg(t::text,'|')) from (select * from \"DripIdentity\" order by 1) t"; $Q -c 'select count(*) from "CharmRefreshRequest"'; $Q -c 'select count(*) from "DripSyncState"'; $Q -c 'select md5(string_agg(t::text,$$|$$)) from (select id,"discordTrackingConsent" from "Collector" order by 1) t'; }
reset(){ $Q >/dev/null <<SQL
UPDATE "Collector" SET "discordTrackingConsent"=true WHERE id='$A';
DELETE FROM "CharmBalance"; DELETE FROM "DripIdentity";
INSERT INTO "DripIdentity"(id,"collectorId","realmId","dripMemberId",status) VALUES ('$ID','$A','$R','member-1','RESOLVED');
INSERT INTO "CharmBalance"("collectorId","realmId","currencyId","dripIdentityId",balance,"observedAt",status) VALUES ('$A','$R','$P','$ID',42.5,now()-interval '2 minutes','CURRENT');
SQL
}
run(){ echo "== $1"; reset; $Q -c "$2" >/dev/null; B=$(snap | md5sum); echo "  page: $(page)"; A2=$(snap | md5sum); [ "$B" = "$A2" ] && echo "  no writes: ok" || echo "  NO-WRITES VIOLATION"; }
run "fresh 42.5" "select 1"
run "zero balance" "UPDATE \"CharmBalance\" SET balance=0"
run "stale 20min" "UPDATE \"CharmBalance\" SET \"observedAt\"=now()-interval '20 minutes'"
run "no observation time" "UPDATE \"CharmBalance\" SET \"observedAt\"=NULL"
run "null balance/UNKNOWN" "UPDATE \"CharmBalance\" SET balance=NULL,status='UNKNOWN'"
run "status UNRESOLVED" "UPDATE \"CharmBalance\" SET status='UNRESOLVED'"
run "status CONFLICT" "UPDATE \"CharmBalance\" SET status='CONFLICT'"
run "identity UNRESOLVED" "UPDATE \"DripIdentity\" SET status='UNRESOLVED'"
run "identity CONFLICT" "UPDATE \"DripIdentity\" SET status='CONFLICT'"
run "identity no member id" "UPDATE \"DripIdentity\" SET \"dripMemberId\"=NULL"
run "identity other realm" "UPDATE \"DripIdentity\" SET \"realmId\"='$O'"
run "balance row other currency" "UPDATE \"CharmBalance\" SET \"currencyId\"='$O'"
run "balance row other realm" "UPDATE \"CharmBalance\" SET \"realmId\"='$O'"
run "consent withdrawn" "UPDATE \"Collector\" SET \"discordTrackingConsent\"=false WHERE id='$A'"
run "no balance row" "DELETE FROM \"CharmBalance\""
