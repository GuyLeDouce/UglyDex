import { z } from 'zod';
import { shareStyleLabels, type ShareStyle } from './share-styles';
import { slugSchema } from './profile';
export const gallerySchema = z
  .object({
    id: z.uuid().optional(),
    revision: z.number().int().positive().optional(),
    slug: slugSchema,
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(500).default(''),
    visibility: z.enum(['PUBLIC', 'UNLISTED', 'PRIVATE']).default('PRIVATE'),
    mode: z
      .enum(['CURRENT_COLLECTION', 'DISCOVERED_HISTORY'])
      .default('CURRENT_COLLECTION'),
    layout: z.enum(['GRID', 'EXHIBITION', 'COMPACT']).default('GRID'),
    coverTokenId: z.number().int().min(1).max(4444).nullable().default(null),
    featured: z.boolean().default(false),
    items: z
      .array(
        z.object({
          tokenId: z.number().int().min(1).max(4444),
          caption: z.string().trim().max(180).default(''),
          section: z.string().trim().max(40).default(''),
          customKey: slugSchema.nullable().optional(),
        }),
      )
      .max(100)
      .refine(
        (a) => new Set(a.map((i) => i.tokenId)).size === a.length,
        'Duplicate Squig',
      ),
  })
  .refine(
    (g) => !g.coverTokenId || g.items.some((i) => i.tokenId === g.coverTokenId),
    'Cover must be in gallery',
  );
export function galleryAccess(
  profilePublic: boolean,
  visibility: string,
  owner = false,
) {
  return (
    owner ||
    (profilePublic && (visibility === 'PUBLIC' || visibility === 'UNLISTED'))
  );
}
export const MAX_SHARE_ACHIEVEMENTS = 8;
export const shareSchema = z
  .object({
    kind: z
      .enum([
        'collector',
        'completion',
        'trophy',
        'collage',
        'squig',
        'passport',
        'custom',
        'achievement',
        'set',
        'gallery',
        'discovery',
        'milestone',
      ])
      .default('collector'),
    entity: slugSchema.or(
      z
        .string()
        .regex(/^[1-9][0-9]{0,3}$/)
        .refine((s) => Number(s) <= 4444),
    ),
    key: z
      .string()
      .regex(/^[a-zA-Z0-9:_-]{1,100}$/)
      .optional(),
    sets: z
      .string()
      .max(1200)
      .regex(/^$|^[a-zA-Z0-9_-]+(,[a-zA-Z0-9_-]+)*$/)
      .refine(
        (v) =>
          v.split(',').length <= 9 &&
          new Set(v.split(',')).size === v.split(',').length,
      )
      .optional(),
    achievements: z
      .string()
      .max(1200)
      .regex(/^$|^[a-zA-Z0-9_-]+(,[a-zA-Z0-9_-]+)*$/)
      .refine(
        (value) =>
          value.split(',').length <= MAX_SHARE_ACHIEVEMENTS &&
          new Set(value.split(',')).size === value.split(',').length,
        'Choose up to 8 unique achievements',
      )
      .optional(),
    ratio: z.enum(['landscape', 'square']).default('landscape'),
    format: z
      .enum([
        'standard',
        'profile-poster',
        'trading-card',
        'collector-card',
        'trophy-card',
      ])
      .optional(),
    template: z
      .enum(Object.keys(shareStyleLabels) as [ShareStyle, ...ShareStyle[]])
      .default('clean'),
    preset: z
      .enum(['featured', 'points', 'recent', 'random'])
      .default('featured'),
    count: z.coerce
      .number()
      .pipe(z.union([z.literal(4), z.literal(9), z.literal(16)]))
      .default(4),
    tokens: z
      .string()
      .regex(/^([1-9][0-9]{0,3})(,[1-9][0-9]{0,3}){0,15}$/)
      .optional(),
    seed: z
      .string()
      .regex(/^[a-z0-9-]{1,24}$/)
      .default('ugly'),
  })
  .strict()
  .refine(
    (q) =>
      q.format !== 'trophy-card' ||
      ((q.kind === 'achievement' || q.kind === 'set') &&
        !!q.key &&
        !q.achievements),
    'Trophy cards require one collector achievement or set',
  )
  .refine(
    (q) =>
      q.format !== 'profile-poster' ||
      (q.kind === 'collector' && q.ratio === 'landscape'),
    'Profile posters require a landscape collector profile',
  )
  .refine(
    (q) => q.format !== 'collector-card' || q.kind === 'collector',
    'Collector cards require a collector profile',
  )
  .refine(
    (q) =>
      q.format !== 'trading-card' ||
      ((q.kind === 'squig' || q.kind === 'passport') &&
        /^[1-9][0-9]{0,3}$/.test(q.entity) &&
        Number(q.entity) <= 4444),
    'Trading cards require a Squig token',
  );
export type ShareSpec = z.infer<typeof shareSchema>;
export type CollectorTradingCard = {
  avatar: string | null;
  avatarTokenId: number | null;
  completion: number | null;
  discovered: number | null;
  traits: number | null;
  historicalSets: number | null;
  achievements: number | null;
  level: number | null;
};
export type ShareCard = {
  trophyCard?: import('./trophy-card').TrophyCardData;
  collectorCard?: CollectorTradingCard;
  tradingCard?: import('./trading-card').TradingCardData;
  profilePoster?: boolean;
  collectorLayout?: {
    avatar: string | null;
    level: number | null;
    completion: number | null;
    squigs: number;
    discovered: number | null;
    sets: { key: string; name: string; icon: string }[];
  };
  achievementIcons?: { key: string; name: string; icon: string }[];
  achievementBadges?: import('./achievement-badges').VisibleAchievementBadge[];
  appearance?: { accent: string; share: ShareStyle };
  variants?: Record<number, { uri: string; sha256: string }>;
  title: string;
  eyebrow: string;
  description: string;
  stats: string[];
  badges: string[];
  tokens: number[];
  path: string;
  indexable: boolean;
  date?: string;
};
export function shareQuery(spec: Partial<ShareSpec> & { entity: string }) {
  return new URLSearchParams(
    Object.entries(spec)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, String(v)]),
  ).toString();
}
export function profileImage(slug: string, unclaimed: boolean) {
  return (
    '/api/share?' +
    shareQuery({
      kind: 'collector',
      entity: slug,
      format: unclaimed ? undefined : 'profile-poster',
    })
  );
}
export function suggestedCopy(card: ShareCard) {
  return card.title + ' — ' + card.description;
}
export function stableShuffle(tokens: number[], seed: string) {
  const hash = (n: number) => {
    let h = 2166136261;
    for (const c of seed + ':' + n)
      h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return h >>> 0;
  };
  return [...tokens].sort((a, b) => hash(a) - hash(b) || a - b);
}
