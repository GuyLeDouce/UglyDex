import 'server-only';
import { db } from './db';
import {
  activeAddresses,
  catalogScope,
  currentCollectionScope,
} from './collections';
import {
  canonicalTokens,
  collectionSets,
  traitCatalog,
} from '@/domain/dex-catalog';
import { evaluateSet, tokenTraits, traitPath } from '@/domain/dex';
import { setIcons } from '@/domain/set-icons';
import { type DexView, personalizedCandidates } from './dex';
import type { progressionView } from './progression';
import { collectorHistory } from './provenance';
import { artworkUrl } from '@/domain/artwork-delivery';
import type { OpenSeaListings } from '@/domain/opensea';
import { activityLabels } from '@/domain/activity';

type Guide = Extract<DexView, { status: 'ready' }>;
type Progress = Extract<
  Awaited<ReturnType<typeof progressionView>>,
  { status: 'ready' }
>;
const tokens = new Map(canonicalTokens.map((t) => [t.tokenId, t]));
const traits = new Map(traitCatalog.map((t) => [t.key, t]));
export async function firstSquigHeldAt(id: string) {
  const wallets = await activeAddresses(id);
  if (!wallets.length) return null;
  // A finalized inbound transfer proves possession even before account creation
  // or wallet verification, and remains evidence after sale or transfer.
  const first = await db().nftTransfer.findFirst({
    where: { ...catalogScope, finalized: true, toAddress: { in: wallets } },
    orderBy: { eventAt: 'asc' },
    select: { eventAt: true },
  });
  return first?.eventAt ?? null;
}

export async function holdingCounts(id: string) {
  const rows = await db().squig.groupBy({
    by: ['og', 'legendary'],
    where: await currentCollectionScope(id),
    _count: true,
  });
  const sum = (key: 'og' | 'legendary') =>
    rows.some((r) => r[key] === null)
      ? null
      : rows.reduce((n, r) => n + (r[key] ? r._count : 0), 0);
  return {
    owned: rows.reduce((n, r) => n + r._count, 0),
    og: sum('og'),
    legendary: sum('legendary'),
  };
}

function setHref(s: { mode: string; key: string }) {
  return s.mode === 'HISTORICAL_DISCOVERY'
    ? '/collection/sets#history-' + s.key
    : '/sets/' + s.key;
}

export function nextMilestones(d: Guide | null, p: Progress | null) {
  const goals = (p?.cards ?? [])
    .filter(
      (a) =>
        !a.blocked &&
        !a.unlocked &&
        a.threshold > 0 &&
        a.progress < a.threshold,
    )
    .map((a) => ({
      name: a.name,
      detail: a.description,
      label: 'Achievement',
      progress: a.progress,
      required: a.threshold,
      icon: a.badge.status === 'hidden' ? null : a.badge.url,
      href: '/me/achievements',
    }));
  for (const s of d?.cards ?? []) {
    if (s.hidden || s.complete || !s.required || s.progress >= s.required)
      continue;
    goals.push({
      name: s.name,
      detail: s.description,
      label: s.mode === 'CURRENT_HOLDING' ? 'Holding set' : 'Historical set',
      progress: s.progress,
      required: s.required,
      icon: setIcons[s.key] ?? null,
      href: setHref(s),
    });
  }
  return goals
    .sort(
      (a, b) =>
        b.progress / b.required - a.progress / a.required ||
        a.required - a.progress - (b.required - b.progress) ||
        a.name.localeCompare(b.name),
    )
    .slice(0, 4);
}

export async function opportunities(
  id: string,
  guide: Guide,
  market: OpenSeaListings,
) {
  if (market.status !== 'available' || !market.listings.length) return [];
  const now = Date.now();
  const listed = new Set(
    market.listings
      .filter((order) => Date.parse(order.expiresAt) > now)
      .map((order) => order.tokenId),
  );
  if (!listed.size) return [];
  const map = await personalizedCandidates(id, guide.updatedAt);
  if (!map) return [];
  const top = Object.entries(map)
    .filter(
      ([key, c]) =>
        listed.has(Number(key)) &&
        !c.owned &&
        (c.missingTraits > 0 || c.sets.length > 0),
    )
    .sort(
      ([i, a], [j, b]) =>
        b.missingTraits - a.missingTraits ||
        b.sets.length - a.sets.length ||
        Number(i) - Number(j),
    );
  if (!top.length) return [];
  const owned = await currentCollectionScope(id);
  const eligible = async (batch: typeof top) => {
    const available = await db().squig.findMany({
      where: {
        ...catalogScope,
        NOT: owned,
        tokenId: { in: batch.map(([n]) => Number(n)) },
        ownerships: { some: { isCurrent: true } },
        activities: {
          none: {
            sourceType: 'maw',
            eventType: 'MAW_DIGESTED',
            recordStatus: 'ACTIVE',
          },
        },
      },
      select: { tokenId: true },
    });
    const ids = new Set(available.map((row) => row.tokenId));
    return batch.filter(([n]) => ids.has(Number(n))).slice(0, 3);
  };
  const picks = await eligible(top.slice(0, 36));
  if (picks.length < 3 && top.length > 36)
    picks.push(...(await eligible(top.slice(36))));
  const known = new Set(guide.traitDiscoveries.map((t) => t.key));
  const held = guide.currentIds.flatMap((n) => tokens.get(n) ?? []),
    history = guide.discoveredIds.flatMap((n) => tokens.get(n) ?? []);
  return picks.slice(0, 3).flatMap(([key, c]) => {
    const t = tokens.get(Number(key));
    if (!t) return [];
    const finishes = collectionSets.filter(
      (s) =>
        !s.hidden &&
        c.sets.includes(s.key) &&
        evaluateSet(s, [...(s.mode === 'CURRENT_HOLDING' ? held : history), t])
          .complete,
    );
    return [
      {
        tokenId: t.tokenId,
        missing: tokenTraits(t).filter((v) => !known.has(v.key)),
        advances: c.sets.length,
        finishes: finishes.map((s) => ({
          key: s.key,
          name: s.name,
          href: setHref(s),
        })),
      },
    ];
  });
}

export async function journey(id: string, d: Guide | null, p: Progress | null) {
  const events = (await collectorHistory(id, 5)).map((e) => ({
    at: e.eventAt,
    name:
      (
        {
          SQUIG_DISCOVERED: 'Discovered',
          COLLECTOR_FIRST_DISCOVERY: 'First discovery',
          SQUIG_ACQUIRED: 'Acquired',
          SQUIG_LOST: 'Parted with',
          OWNERSHIP_CONFIRMED: 'Holding confirmed',
        } as Record<string, string>
      )[e.eventType] ??
      activityLabels[e.eventType] ??
      e.eventType.toLowerCase().replaceAll('_', ' '),
    detail: e.tokenId ? 'Squig #' + e.tokenId : 'Ownership history',
    href: e.tokenId ? '/squig/' + e.tokenId : '/me',
    image: e.tokenId ? artworkUrl(e.tokenId, 96) : null,
  }));
  for (const m of p?.milestones ?? [])
    events.push({
      at: m.at,
      name: 'Level reached',
      detail: 'Level ' + m.level,
      href: '/me/achievements',
      image: null,
    });
  for (const a of p?.recent ?? [])
    if (a.at)
      events.push({
        at: a.at,
        name: 'Achievement unlocked',
        detail: a.name,
        href: '/me/achievements',
        image: a.badge.status === 'hidden' ? null : a.badge.url,
      });
  for (const s of d?.cards ?? [])
    if (s.firstCompletedAt && s.revealed)
      events.push({
        at: s.firstCompletedAt,
        name: 'First set completion',
        detail: s.name,
        href: setHref(s),
        image: setIcons[s.key] ?? null,
      });
  for (const t of d?.traitDiscoveries ?? []) {
    const trait = traits.get(t.key);
    if (trait)
      events.push({
        at: t.at,
        name: 'Trait discovered',
        detail: trait.value + ' · ' + trait.type,
        href: traitPath(trait.type, trait.value),
        image: artworkUrl(t.tokenId, 96),
      });
  }
  return events.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5);
}
