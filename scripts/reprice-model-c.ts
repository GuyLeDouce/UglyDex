import { configuredAdminOwner } from '../src/domain/admin-profiles';
import { SQUIGS_CONTRACT } from '../src/domain/validation';
import { db } from '../src/server/db';
import { readEnv } from '../src/server/env';
import { walletInventory, marketRequest } from '../src/server/claim-portal';
let stage = 'owner';
async function run() {
  const env = readEnv();
  const externalId = configuredAdminOwner(
    env.ADMIN_OWNER_DISCORD_ID,
    env.ADMIN_DISCORD_IDS,
  );
  if (
    !externalId ||
    process.env.RAILWAY_ENVIRONMENT_ID !==
      'bcdfc79e-f8e2-4745-99b5-b3c67e4b75d9'
  )
    throw Error();
  const owner = await db().externalIdentity.findUnique({
    where: { provider_externalId: { provider: 'DISCORD', externalId } },
    select: {
      authenticatedAt: true,
      username: true,
      collector: {
        select: {
          id: true,
          displayName: true,
          avatar: true,
          discordTrackingConsent: true,
        },
      },
    },
  });
  if (!owner?.authenticatedAt || !owner.collector.discordTrackingConsent)
    throw Error();
  const actor = {
    ...owner.collector,
    admin: true,
    discord: { externalId, username: owner.username },
  };
  stage = 'snapshot';
  const read = () => walletInventory(actor, { action: 'read' });
  const before = await read();
  const listed = before.items.filter((i) => i.state === 'listed');
  const targets = listed.filter((i) => i.contract === SQUIGS_CONTRACT);
  const plan = targets.map((i) => ({
    token: i.token,
    key: i.key,
    old: i.price,
    price: i.value,
  }));
  if (
    plan.some(
      (i) =>
        !i.price || i.price < 30000 || (i.price > 500000 && i.price !== 850000),
    )
  )
    throw Error();
  stage = 'audit';
  const id = '961e9f5b-010c-4e22-b3ca-8c4b515f59ee';
  await db().operationalAudit.create({
    data: {
      id,
      actor: 'maintenance',
      action: 'MODEL_C_REPRICE',
      subject: before.wallet,
      detail: { source: before.source, plan },
    },
  });
  console.log(
    'ModelCJob plan',
    JSON.stringify({
      source: before.source,
      listed: listed.length,
      other: listed.length - targets.length,
      plan,
    }),
  );
  for (const t of plan) {
    if (t.old === t.price) continue;
    stage = 'edit ' + t.token;
    try {
      const next = await walletInventory(actor, {
        action: 'edit',
        key: t.key,
        price: t.price!,
        publish: true,
      });
      if (
        !next.items.some(
          (i) =>
            i.contract === SQUIGS_CONTRACT &&
            i.token === t.token &&
            i.price === t.price &&
            i.state === 'listed',
        )
      )
        console.log('ModelCJob skipped', t.token, next.message);
    } catch {
      console.log('ModelCJob check', t.token);
    }
  }
  stage = 'verify';
  const after = await read();
  const mismatch = plan.filter(
    (t) =>
      !after.items.some(
        (i) =>
          i.token === t.token &&
          i.contract === SQUIGS_CONTRACT &&
          i.state === 'listed' &&
          i.price === t.price &&
          i.value === t.price,
      ),
  );
  console.log(
    'ModelCJob inventory',
    JSON.stringify({
      mismatch,
      count: plan.length,
      total: plan.reduce((a, t) => a + t.price!, 0),
    }),
  );
  stage = 'shelf';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const shelf = await marketRequest(actor);
      if (!('items' in shelf)) throw Error();
      const missing = plan.filter(
        (t) =>
          !shelf.items.some(
            (i) =>
              i.token === t.token &&
              i.contract === SQUIGS_CONTRACT &&
              i.price === t.price,
          ),
      );
      console.log(
        'ModelCJob verified',
        JSON.stringify({
          missing,
          count: shelf.items.length,
          custom: shelf.custom?.price,
        }),
      );
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 2200));
    }
  }
  throw Error();
}
run()
  .catch((e) => {
    console.error('ModelCJob failed', stage, e?.name, e?.code);
    process.exitCode = 1;
  })
  .finally(() => db().$disconnect());
