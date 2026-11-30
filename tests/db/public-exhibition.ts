import { randomBytes } from 'node:crypto';
import { db } from '../../src/server/db';
import { authHash } from '../../src/server/auth';
import { catalogScope } from '../../src/server/collections';
import { COLLECTION_RULESET } from '../../src/domain/dex';
import { traitCatalog } from '../../src/domain/dex-catalog';
import { shareCard } from '../../src/server/sharing';

export async function publicExhibitionTests(
  base: string,
  check: (v: unknown, m: string) => void,
) {
  const addresses = [0, 1].map(() => '0x' + randomBytes(20).toString('hex'));
  const c = await db().collector.create({
    data: {
      slug: 'exhibition-regression',
      displayName: 'Museum Keeper',
      isPublic: true,
      showUsername: true,
      showWallets: false,
      showDiscord: false,
      claimedAt: new Date(),
      onboardingCompletedAt: new Date(),
      wallets: {
        create: addresses.map((walletAddress) => ({
          chainId: 1,
          walletAddress,
          source: 'SIWE',
          verifiedAt: new Date(),
        })),
      },
    },
  });
  const visitor = await db().collector.create({
    data: {
      slug: 'exhibition-visitor',
      isPublic: false,
      onboardingCompletedAt: new Date(),
    },
  });
  const token = async (id: string) => {
    const value = randomBytes(32).toString('hex');
    await db().authSession.create({
      data: {
        collectorId: id,
        tokenHash: authHash(value),
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    return 'uglydex_session=' + value;
  };
  const path = '/collector/' + c.slug;
  const read = async (cookie = '', suffix = '') =>
    (await fetch(base + path + suffix, { headers: { Cookie: cookie } })).text();
  const source = await db().squig.findMany({
    where: catalogScope,
    orderBy: { tokenId: 'asc' },
    take: 111,
    select: { id: true, tokenId: true },
  });
  check(source.length === 111, 'large profile fixture has indexed Squigs');
  const ownerCookie = await token(c.id),
    visitorCookie = await token(visitor.id);
  const holds = source.map((s, i) => ({
    squigId: s.id,
    walletAddress: addresses[i % 2],
    source: 'fixture',
    sourceKey: 'exhibit:' + i,
    blockNumber: 1n,
    blockHash: 'fixture',
    isCurrent: true,
  }));
  // Keep this persona independent of the other indexed fixture holders.
  for (const row of holds)
    await db().squigOwnership.updateMany({
      where: { squigId: row.squigId, isCurrent: true },
      data: { isCurrent: false },
    });
  await db().squigOwnership.create({ data: holds[0] });
  let html = await read();
  check(
    html.includes('Collection highlights') &&
      !html.includes('PERSONALLY SELECTED') &&
      html.includes('Claim your profile'),
    'one-Squig guest profile labels automatic highlight and offers claim',
  );
  check(
    !html.includes('Edit my profile') &&
      !html.includes(addresses[0]) &&
      !html.includes(c.id),
    'logged-out response omits owner controls and private IDs',
  );
  check(
    html.includes('og:image') &&
      html.includes('rel="canonical"') &&
      html.includes(path),
    'logged-out share metadata and canonical profile',
  );
  // Exercise the ready personal guide. A pending fixture bypasses category reads.
  await db().collectionSnapshot.create({
    data: {
      ruleset: COLLECTION_RULESET,
      collectorId: c.id,
      discovered: 1,
      traits: 1,
      historicalSets: 0,
      currentSets: 0,
      overall: 0,
      discoveredTokenIds: [source[0].tokenId],
      currentTokenIds: [source[0].tokenId],
      candidates: {},
    },
  });
  await db().collectorTraitDiscovery.create({
    data: {
      ruleset: COLLECTION_RULESET,
      collectorId: c.id,
      traitKey: traitCatalog[0].key,
      tokenId: source[0].tokenId,
      firstDiscoveredAt: new Date(),
      evidence: 'fixture',
    },
  });
  await db().collectionJob.deleteMany({ where: { collectorId: c.id } });
  const category = '<dt>' + traitCatalog[0].type + '</dt>';
  for (const showWallets of [true, false]) {
    await db().collector.update({ where: { id: c.id }, data: { showWallets } });
    const discoveries = await read('', '/discoveries');
    check(
      discoveries.includes('Trait discovery completion') &&
        discoveries.includes(category) === showWallets,
      'ready discoveries renders and respects showWallets=' + showWallets,
    );
  }
  await db().squigOwnership.createMany({ data: holds.slice(1) });
  await db().collector.update({
    where: { id: c.id },
    data: { featuredTokenIds: [source[0].tokenId] },
  });
  html = await read(visitorCookie);
  check(
    html.includes('PERSONALLY SELECTED') &&
      html.includes('111') &&
      !html.includes('Edit my profile'),
    'large two-wallet collection renders for another signed-in collector',
  );
  check(
    (await read(ownerCookie)).includes('Edit my profile'),
    'owner receives editing shortcut',
  );
  await db().collector.update({
    where: { id: c.id },
    data: { collectionVisibility: 'FEATURED_ONLY' },
  });
  const card = await shareCard({ kind: 'collector', entity: c.slug });
  check(
    card?.tokens.join(',') === String(source[0].tokenId) &&
      card.collectorLayout?.avatar === null,
    'featured-only preview never autofills with unselected holdings or avatar',
  );
  await db().squigOwnership.updateMany({
    where: { sourceKey: { startsWith: 'exhibit:' } },
    data: { isCurrent: false },
  });
  html = await read();
  check(
    !html.includes('PERSONALLY SELECTED') &&
      !html.includes('Collection highlights'),
    'sold holdings disappear from the current showcase',
  );
  await db().collector.update({
    where: { id: c.id },
    data: { isPublic: false },
  });
  check(
    !(await read()).includes('Museum Keeper') &&
      !(await shareCard({ kind: 'collector', entity: c.slug })),
    'privacy change immediately withdraws personalized page and preview',
  );
  await db().collector.update({
    where: { id: c.id },
    data: { isPublic: true, mergedIntoCollectorId: visitor.id },
  });
  check(
    !(await read()).includes('Museum Keeper') &&
      !(await read('', '/discoveries')).includes('Museum Keeper') &&
      !(await shareCard({ kind: 'collector', entity: c.slug })),
    'merged source profile and previews stay unpublished',
  );
}
