import {
  achievementTrophy,
  isCurrentSetCard,
  setTrophy,
} from '@/domain/trophy-card';
import { collectorAvatar, publicCollectorAvatar } from './collector-avatar';
import { GALLERIES_ENABLED } from '@/domain/features';
import { favoriteTokenIds } from './favorites';
import { publicNameSelect, publicCollectorName } from './public-collector-name';
import 'server-only';
import { tradingCardData } from '@/domain/trading-card';
import { shareCapacity } from '@/domain/share-capacity';
import {
  rankedShareAchievements,
  rankedShareSets,
  favoriteFirst,
} from './share-selection';
import { setIcons } from '@/domain/set-icons';
import { threadIcon } from '@/domain/thread-icons';
import { resolveShareStyle } from '@/domain/share-styles';
import type { Metadata } from 'next';
import { db } from './db';
import { readEnv } from './env';
import {
  shareSchema,
  shareQuery,
  stableShuffle,
  type ShareSpec,
  type ShareCard,
} from '@/domain/sharing';
import { catalogScope, currentCollectionScope } from './collections';
import { eligibleGalleryTokens, galleryView } from './galleries';
import { progressionView } from './progression';
import { dexView } from './dex';
import { RULESET } from '@/domain/progression';
import { COLLECTION_RULESET } from '@/domain/dex';
import { ecosystemSummary } from './activity';
import { appearance } from './cosmetics';
import { displayCustom } from './collectibles';
export function absoluteUrl(path: string) {
  return new URL(path, readEnv().PUBLIC_BASE_URL).href;
}
// Explicit allowlisted presentation DTO. No identity credentials, evidence JSON or raw source IDs.
export async function shareCard(
  input: unknown,
  viewerId?: string,
): Promise<ShareCard | null> {
  const q = shareSchema.parse(input);
  if (q.kind === 'gallery' && !GALLERIES_ENABLED) return null;
  const generic = {
    stats: [] as string[],
    badges: [] as string[],
    tokens: [] as number[],
    indexable: true,
  };
  if (q.kind === 'custom') {
    const n = Number(q.entity);
    if (!Number.isInteger(n) || n < 1 || n > 4444 || !q.key) return null;
    const custom = await db().squigCustom.findFirst({
      where: {
        key: q.key,
        status: 'VERIFIED',
        squig: { ...catalogScope, tokenId: n },
      },
      select: {
        key: true,
        name: true,
        artist: true,
        description: true,
        issuedAt: true,
        artwork: { select: { uri: true, sha256: true } },
      },
    });
    if (!custom) return null;
    return {
      ...generic,
      title: 'Squig #' + n,
      eyebrow: 'OFFICIAL CUSTOM',
      description: custom.name,
      stats: custom.artist ? ['Art by ' + custom.artist] : [],
      badges: ['UglyDex presentation · original NFT unchanged'],
      tokens: [n],
      variants: { [n]: custom.artwork },
      path:
        '/share?' +
        shareQuery({ kind: 'custom', entity: String(n), key: custom.key }),
      ...(custom.issuedAt ? { date: custom.issuedAt.toISOString() } : {}),
    };
  }
  if (q.format === 'trading-card') {
    const s = await db().squig.findFirst({
      where: { ...catalogScope, tokenId: Number(q.entity) },
      select: {
        tokenId: true,
        rarityTier: true,
        legendary: true,
        og: true,
        uglyPoints: true,
        mawRank: true,
        metadataSourceHash: true,
        metadataUpdatedAt: true,
        traits: { select: { traitType: true, value: true } },
      },
    });
    if (!s) return null;
    return {
      ...generic,
      title: 'Squig #' + s.tokenId,
      eyebrow: 'SQUIGS RELOADED · TRADING CARD',
      description: 'Original artwork. Every Squig has a story.',
      tokens: [s.tokenId],
      path:
        '/share?' +
        shareQuery({
          kind: 'passport',
          entity: String(s.tokenId),
          format: 'trading-card',
        }),
      tradingCard: tradingCardData(s),
    };
  }
  if (q.kind === 'squig' || q.kind === 'passport') {
    const n = Number(q.entity);
    if (!Number.isInteger(n) || n < 1 || n > 4444) return null;
    const s = await db().squig.findFirst({
      where: { ...catalogScope, tokenId: n },
      select: {
        id: true,
        tokenId: true,
        uglyPoints: true,
        mawRank: true,
        provenance: true,
      },
    });
    if (!s) return null;
    const p = await progressionView('SQUIG', s.id, true);
    const stats = [
      ...(p?.status === 'ready' ? ['Level ' + p.level] : []),
      ...(s.uglyPoints !== null
        ? [s.uglyPoints.toString() + ' UglyPoints']
        : []),
      ...(s.mawRank !== null ? ['Maw Rank #' + s.mawRank] : []),
    ];
    if (q.kind === 'passport') {
      const e = await ecosystemSummary({ squigId: s.id, public: true });
      if (e.duels.played)
        stats.push(e.duels.played + ' tracked Duels', e.duels.wins + ' wins');
      if (s.provenance?.complete && !s.provenance.dirty)
        stats.push(s.provenance.transferCount + ' transfers');
    }
    return {
      ...generic,
      title: 'Squig #' + n,
      eyebrow:
        q.kind === 'passport' ? 'EVERY SQUIG HAS A STORY' : 'SQUIGS RELOADED',
      description: 'Traits, provenance and a beautifully strange history.',
      stats: stats.slice(0, 6),
      achievementBadges:
        p?.status === 'ready' ? p.badgeSummary.badges.slice(0, 3) : [],
      badges:
        p?.status === 'ready'
          ? p.badgeSummary.badges.slice(0, 3).map((a) => a.name)
          : [],
      tokens: [n],
      path:
        q.kind === 'passport'
          ? '/share?' + shareQuery({ kind: q.kind, entity: String(n) })
          : '/squig/' + n,
    };
  }
  const c = await db().collector.findUnique({
    where: { slug: q.entity },
    select: {
      id: true,
      ...publicNameSelect,
      avatar: true,
      isPublic: true,
      mergedIntoCollectorId: true,
      collectionVisibility: true,
      featuredTokenIds: true,
    },
  });
  if (!c || c.mergedIntoCollectorId || (!c.isPublic && c.id !== viewerId))
    return null;
  const name = publicCollectorName(c),
    base = '/collector/' + c.slug;
  if (q.kind === 'gallery') {
    if (!q.key) return null;
    const g = await galleryView(c.slug, q.key, viewerId);
    if (!g) return null;
    return {
      ...generic,
      title: g.name,
      eyebrow: 'A GALLERY BY ' + name,
      description:
        g.description || 'A personally curated Squigs Reloaded exhibition.',
      tokens: g.coverTokenId
        ? [g.coverTokenId]
        : g.items.slice(0, 9).map((i) => i.tokenId),
      stats: [
        g.mode === 'CURRENT_COLLECTION'
          ? 'Current collection'
          : 'Discovered history',
      ],
      path: base + '/gallery/' + g.slug,
      indexable: g.indexable,
      variants: Object.fromEntries(
        g.items.filter((i) => i.variant).map((i) => [i.tokenId, i.variant!]),
      ),
      appearance: { accent: g.appearance.accent, share: g.appearance.share },
      badges: g.items.some((i) => i.variant)
        ? ['Includes Official Custom artwork']
        : [],
    };
  }
  // Only an explicit authenticated owner preview may use private projections.
  const poster = q.format === 'profile-poster';
  if (poster && !c.isPublic) return null;
  const publicView = poster || c.id !== viewerId;
  const avatarForShare = () =>
    publicView ? publicCollectorAvatar(c) : collectorAvatar(c.id, c.avatar);
  const [p, d] = await Promise.all([
    progressionView('COLLECTOR', c.id, publicView),
    dexView(c.id, publicView),
  ]);
  if (q.format === 'collector-card') {
    const avatar = await avatarForShare();
    return collectorCardPresentation(c, name, avatar, d, p);
  }
  const permitTokens = !publicView || c.collectionVisibility !== 'HIDDEN';
  const featured = permitTokens ? await favoriteTokenIds(c.id) : [];
  let card: ShareCard = {
    ...generic,
    title: name,
    eyebrow:
      d?.status === 'ready' && d.basis === 'wallet'
        ? 'UNCLAIMED WALLET · PUBLIC TRACKING'
        : 'UGLYDEX COLLECTOR',
    description: 'Still ugly. Still hunting.',
    path: base,
    indexable: c.isPublic,
    achievementBadges:
      p?.status === 'ready' && ['collector', 'trophy'].includes(q.kind)
        ? p.badgeSummary.badges.slice(0, 3)
        : [],
    tokens: featured.slice(0, 6),
    stats: [
      ...(p?.status === 'ready' ? ['Level ' + p.level] : []),
      ...(d?.status === 'ready'
        ? [
            d.score.overall.toFixed(1) + '% Field Guide Mastery',
            d.discovered +
              (d.basis === 'wallet'
                ? ' Squigs tracked in wallet history'
                : ' Squigs discovered'),
          ]
        : []),
    ],
    badges:
      p?.status === 'ready'
        ? [
            ...new Set([
              ...(p.title ? [p.title] : []),
              ...p.badgeSummary.badges.slice(0, 3).map((a) => a.name),
            ]),
          ]
        : [],
  };
  if (q.kind === 'collector') {
    const capacity = shareCapacity(q.ratio);
    const available =
      p?.status === 'ready'
        ? p.cards.filter((a) => a.unlocked && a.badge.status === 'earned')
        : [];
    const badgeKeys = q.achievements?.split(',').filter(Boolean);
    if (
      badgeKeys &&
      (badgeKeys.length > 8 ||
        badgeKeys.some((key) => !available.some((a) => a.key === key)))
    )
      return null;
    const chosen = badgeKeys
      ? badgeKeys.map((key) => available.find((a) => a.key === key)!)
      : rankedShareAchievements(available, capacity.achievements);
    const completed =
      d?.status === 'ready' ? d.holdingCards.filter(isCurrentSetCard) : [];
    const setKeys = q.sets?.split(',').filter(Boolean);
    if (setKeys?.some((key) => !completed.some((s) => s.key === key)))
      return null;
    const chosenSets = setKeys
      ? setKeys.map((key) => completed.find((s) => s.key === key)!)
      : rankedShareSets(completed, capacity.sets);
    card.achievementBadges = chosen.flatMap((a) =>
      a.badge.status === 'earned' ? [a.badge] : [],
    );
    card.badges = [
      ...new Set([
        ...(p?.status === 'ready' && p.title ? [p.title] : []),
        ...card.achievementBadges.map((badge) => badge.name),
      ]),
    ];
    card.collectorLayout = {
      avatar: (await avatarForShare())?.url ?? null,
      level: p?.status === 'ready' ? p.level : null,
      completion: d?.status === 'ready' ? d.score.overall : null,
      squigs: await db().squig.count({
        where: await currentCollectionScope(c.id),
      }),
      discovered: d?.status === 'ready' ? d.discovered : null,
      sets: chosenSets.map((s) => ({
        key: s.key,
        name: s.name,
        icon: setIcons[s.key] ?? '/icons/status/completes-set.png',
      })),
    };
    const ranked =
      !publicView || c.collectionVisibility === 'FULL'
        ? await db().squig.findMany({
            where: await currentCollectionScope(c.id),
            orderBy: [
              { mawRank: { sort: 'asc', nulls: 'last' } },
              { uglyPoints: { sort: 'desc', nulls: 'last' } },
              { tokenId: 'asc' },
            ],
            select: { tokenId: true },
            take: capacity.squigs,
          })
        : [];
    card.tokens = favoriteFirst(
      featured,
      ranked.map((s) => s.tokenId),
      capacity.squigs,
    );
    if (poster) {
      card.profilePoster = true;
      card.tokens = card.tokens.slice(0, 3);
    } else
      card.path =
        '/share?' +
        shareQuery({
          kind: 'collector',
          entity: c.slug,
          achievements: q.achievements,
          sets: q.sets,
        });
  } else if (q.kind === 'completion') {
    if (d?.status !== 'ready') return null;
    card = {
      ...card,
      eyebrow: 'THE FIELD GUIDE',
      title: name + '’s UglyDex',
      stats: [
        d.score.overall.toFixed(1) + '% MASTERY',
        d.discovered + ' / 4,444 Squigs',
        d.traits + ' / ' + d.traitTotal + ' traits',
        d.historicalSets + ' / ' + d.historicalTotal + ' sets achieved',
      ],
      badges: [],
      path: '/share?' + shareQuery({ kind: q.kind, entity: c.slug }),
    };
  } else if (q.kind === 'trophy') {
    card = {
      ...card,
      eyebrow: 'TROPHY CASE',
      badges: [
        ...card.badges,
        ...(d?.status === 'ready'
          ? d.holdingCards
              .filter((s) => s.featured && isCurrentSetCard(s))
              .map((s) => s.name)
          : []),
      ].slice(0, 7),
      path: '/share?' + shareQuery({ kind: q.kind, entity: c.slug }),
    };
  } else if (q.kind === 'achievement') {
    if (p?.status !== 'ready') return null;
    const keys = q.achievements?.split(',') ?? (q.key ? [q.key] : []);
    if (!keys.length) return null;
    const selected = keys.map((key) =>
      p.cards.find(
        (a) => a.key === key && a.unlocked && a.badge.status === 'earned',
      ),
    );
    if (selected.some((a) => !a)) return null;
    const earned = selected.filter((a) => !!a);
    const a = earned[0];
    const avatar = q.format === 'trophy-card' ? await avatarForShare() : null;
    const trophy =
      q.format === 'trophy-card'
        ? achievementTrophy(a, {
            collector: name,
            avatarTokenId: avatar?.tokenId ?? null,
          })
        : null;
    if (q.format === 'trophy-card' && !trophy) return null;
    card = {
      ...card,
      ...(trophy ? { trophyCard: trophy } : {}),
      title: earned.length === 1 ? a.name : `${name}’s achievements`,
      achievementBadges: earned.flatMap((a) =>
        a.badge.status === 'earned' ? [a.badge] : [],
      ),
      achievementIcons: earned.map((a) => ({
        key: a.key,
        name: a.name,
        icon: threadIcon('achievement', a.key),
      })),
      eyebrow: 'UNLOCKED BY ' + name,
      description:
        earned.length === 1
          ? a.description
          : `${earned.length} earned milestones. Real history.`,

      stats: [
        earned.length === 1
          ? a.tier + ' achievement'
          : `${earned.length} achievements`,
      ],
      tokens: [],
      badges: [],
      path:
        '/share?' +
        shareQuery({
          kind: q.kind,
          entity: c.slug,
          ...(q.format === 'trophy-card' ? { format: q.format } : {}),
          ...(q.achievements
            ? { achievements: q.achievements }
            : { key: q.key }),
        }),
    };
  } else if (q.kind === 'set') {
    const s =
      d?.status === 'ready'
        ? d.holdingCards.find((s) => s.key === q.key && isCurrentSetCard(s))
        : null;
    if (!s) return null;
    const avatar = q.format === 'trophy-card' ? await avatarForShare() : null;
    const trophy =
      q.format === 'trophy-card'
        ? setTrophy(s, {
            collector: name,
            avatarTokenId: avatar?.tokenId ?? null,
          })
        : null;
    card = {
      ...(trophy ? { trophyCard: trophy } : {}),
      ...card,
      title: s.name,
      eyebrow: 'COMPLETED BY ' + name,
      description: s.description,

      stats: [
        s.mode === 'CURRENT_HOLDING'
          ? 'Currently complete'
          : 'Historical discovery complete',
      ],
      badges: [],
      tokens:
        q.format === 'trophy-card'
          ? []
          : c.collectionVisibility === 'HIDDEN' && c.id !== viewerId
            ? []
            : [...new Set(s.requirements.flatMap((r) => r.tokens))]
                .sort((a, b) => a - b)
                .slice(0, 16),
      path:
        '/share?' +
        shareQuery({
          kind: q.kind,
          entity: c.slug,
          key: q.key,
          ...(q.format === 'trophy-card' ? { format: q.format } : {}),
        }),
    };
  } else if (q.kind === 'collage') {
    if (!permitTokens) return null;
    const allowed =
      c.id === viewerId || c.collectionVisibility === 'FULL'
        ? (await eligibleGalleryTokens(c.id, 'CURRENT_COLLECTION')).current
        : featured;
    let tokens: number[];
    if (q.tokens) {
      tokens = q.tokens.split(',').map(Number);
      if (
        ![4, 9, 16].includes(tokens.length) ||
        new Set(tokens).size !== tokens.length ||
        tokens.some((t) => !allowed.includes(t))
      )
        return null;
    } else if (q.preset === 'featured') tokens = featured.slice(0, q.count);
    else if (q.preset === 'random')
      tokens = stableShuffle(allowed, q.seed).slice(0, q.count);
    else {
      const rows = await db().squig.findMany({
        where: { ...catalogScope, tokenId: { in: allowed } },
        orderBy:
          q.preset === 'points'
            ? [
                { uglyPoints: { sort: 'desc', nulls: 'last' } },
                { tokenId: 'asc' },
              ]
            : [{ tokenId: 'asc' }],
        select: {
          tokenId: true,
          ownerships: {
            where: { isCurrent: true },
            select: { observedAt: true, acquiredAt: true },
            take: 1,
          },
        },
      });
      if (q.preset === 'recent')
        rows.sort(
          (a, b) =>
            ((
              b.ownerships[0]?.acquiredAt ?? b.ownerships[0]?.observedAt
            )?.getTime() ?? 0) -
              ((
                a.ownerships[0]?.acquiredAt ?? a.ownerships[0]?.observedAt
              )?.getTime() ?? 0) || a.tokenId - b.tokenId,
        );
      tokens = rows.slice(0, q.count).map((s) => s.tokenId);
    }
    if (!tokens.length) return null;
    card = {
      ...card,
      eyebrow: 'COLLECTION COLLAGE',
      description: 'A few of my favourite freaks.',
      stats: [tokens.length + ' currently owned Squigs'],
      tokens,
      badges: [],
      path:
        '/share?' +
        shareQuery({
          kind: q.kind,
          entity: c.slug,
          preset: q.preset,
          count: q.count,
          tokens: q.tokens,
          seed: q.seed,
        }),
    };
  } else if (q.kind === 'discovery') {
    const n = Number(q.key);
    if (
      d?.status !== 'ready' ||
      (publicView &&
        (!c.showWallets ||
          !permitTokens ||
          (c.collectionVisibility === 'FEATURED_ONLY' &&
            !featured.includes(n))))
    )
      return null;
    const privateDex = await dexView(c.id);
    if (privateDex?.status !== 'ready' || !privateDex.discoveredIds.includes(n))
      return null;
    const discovery = await db().squigDiscovery.findFirst({
      where: {
        collectorId: c.id,
        squig: { ...catalogScope, tokenId: n },
        everOwned: true,
        attributionStatus: 'CONFIRMED',
      },
      select: { discoveredAt: true },
    });
    if (!discovery) return null;
    card = {
      ...card,
      title: 'Squig #' + n,
      eyebrow: 'NEW UGLY DISCOVERED BY ' + name,
      description: 'Another strange story in the field guide.',
      date: discovery.discoveredAt.toISOString(),
      tokens: [n],
      stats: [],
      badges: [],
      path:
        '/share?' +
        shareQuery({
          kind: q.kind,
          entity: c.slug,
          key: q.key,
        }),
    };
  } else if (
    q.kind === 'milestone' &&
    /^level:[1-9][0-9]{0,4}$/.test(q.key ?? '')
  ) {
    if (p?.status !== 'ready') return null;
    const level = Number(q.key!.split(':')[1]);
    const m = await db().progressionMilestone.findUnique({
      where: {
        ruleset_subjectType_subjectId_level: {
          ruleset: RULESET,
          subjectType: 'COLLECTOR',
          subjectId: c.id,
          level,
        },
      },
    });
    if (!m || p.level < level) return null;
    card = {
      ...card,
      title: 'Level ' + level,
      eyebrow: 'MILESTONE BY ' + name,
      description: 'Real history. Lasting character.',
      date: m.reachedAt.toISOString(),
      stats: [],
      badges: [],
      path:
        '/share?' +
        shareQuery({
          kind: q.kind,
          entity: c.slug,
          key: q.key,
        }),
    };
  } else if (q.kind === 'milestone') {
    if (
      d?.status !== 'ready' ||
      !/^(completion|mastery):(1|5|10|25|50|75|90|100)$/.test(q.key ?? '')
    )
      return null;
    const m = await db().collectionMilestone.findUnique({
      where: {
        ruleset_collectorId_key: {
          ruleset: COLLECTION_RULESET,
          collectorId: c.id,
          key: q.key!,
        },
      },
    });
    if (!m || m.revokedAt) return null;
    card = {
      ...card,
      title:
        q.key!.split(':')[1] +
        (q.key!.startsWith('mastery:')
          ? '% Field Guide Mastery'
          : '% UglyDex (legacy)'),
      eyebrow: 'MILESTONE BY ' + name,
      description: 'A field guide built from real discoveries.',
      date: m.reachedAt.toISOString(),
      stats: [],
      badges: [],
      path:
        '/share?' +
        shareQuery({
          kind: q.kind,
          entity: c.slug,
          key: q.key,
        }),
    };
  }
  const style = await appearance(c.id);
  card.appearance = { accent: style.accent, share: style.share };
  // Selected artwork is a current-owner preference, never historical evidence.
  const variants = await Promise.all(
    card.tokens.map(async (n) => ({
      token: n,
      art: await displayCustom(c.id, n),
    })),
  );
  card.variants = Object.fromEntries(
    variants
      .filter((v) => v.art)
      .map((v) => [v.token, { uri: v.art!.uri, sha256: v.art!.sha256 }]),
  );
  if (variants.some((v) => v.art))
    card.badges = [...card.badges.slice(0, 3), 'Official Custom artwork'];
  return card;
}
export async function shareMetadata(
  spec: Partial<ShareSpec> & { entity: string },
): Promise<Metadata> {
  try {
    const q = shareSchema.parse(spec),
      c = await shareCard(q);
    if (!c)
      return { title: 'UglyDex', robots: { index: false, follow: false } };
    const url = absoluteUrl(c.path),
      image = absoluteUrl(
        '/api/share?' +
          shareQuery({
            ...q,
            format: q.format === 'trophy-card' ? q.format : undefined,
            template: resolveShareStyle(spec.template, c.appearance?.share),
          }),
      );
    return {
      title: c.title + ' | UglyDex',
      description: c.description,
      alternates: { canonical: url },
      robots: { index: c.indexable, follow: c.indexable },
      openGraph: {
        title: c.title,
        description: c.description,
        url,
        images: [
          {
            url: image,
            width:
              q.format === 'trophy-card'
                ? 1500
                : q.ratio === 'square'
                  ? 1080
                  : 1200,
            height:
              q.format === 'trophy-card'
                ? 2100
                : q.ratio === 'square'
                  ? 1080
                  : 630,
          },
        ],
        type: 'website',
      },
      twitter: {
        card: 'summary_large_image',
        title: c.title,
        description: c.description,
        images: [image],
      },
    };
  } catch {
    return { title: 'UglyDex', robots: { index: false, follow: false } };
  }
}

export function collectorCardPresentation(
  c: { slug: string; isPublic: boolean },
  name: string,
  avatar: Awaited<ReturnType<typeof collectorAvatar>>,
  d: Awaited<ReturnType<typeof dexView>>,
  p: Awaited<ReturnType<typeof progressionView>>,
): ShareCard {
  return {
    stats: [],
    badges: [],
    tokens: [],
    title: name,
    eyebrow: 'UGLYDEX · COLLECTOR CARD',
    description: 'Your collection. Your history. Your legacy.',
    indexable: c.isPublic,
    path:
      '/share?' +
      shareQuery({
        kind: 'collector',
        entity: c.slug,
        format: 'collector-card',
      }),
    collectorCard: {
      avatar: avatar?.url ?? null,
      avatarTokenId: avatar?.tokenId ?? null,
      completion: d?.status === 'ready' ? d.score.overall : null,
      discovered: d?.status === 'ready' ? d.discovered : null,
      traits: d?.status === 'ready' ? d.traits : null,
      historicalSets: d?.status === 'ready' ? d.historicalSets : null,
      achievements: p?.status === 'ready' ? p.count : null,
      level: p?.status === 'ready' ? p.level : null,
    },
  };
}
