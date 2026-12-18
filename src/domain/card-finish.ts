import type { CardRarity } from './trading-card';

// Presentation only: never infer or change the indexed rarity or OG status.
export const cardFinishes: Record<
  CardRarity,
  { label: string; foil: number; sheen: number; facets: number }
> = {
  common: { label: 'Matte print', foil: 0, sheen: 0.07, facets: 0 },
  uncommon: { label: 'Satin metal', foil: 0, sheen: 0.22, facets: 0 },
  rare: { label: 'Spectrum foil', foil: 0.38, sheen: 0.25, facets: 1 },
  epic: { label: 'Prismatic foil', foil: 0.52, sheen: 0.32, facets: 2 },
  legendary: { label: 'Legendary prism', foil: 0.62, sheen: 0.38, facets: 3 },
  unclassified: { label: 'Standard print', foil: 0, sheen: 0.07, facets: 0 },
};
export type CardFinish = {
  rarity: CardRarity;
  og: boolean;
  collector?: boolean;
  trophy?: boolean;
  legendary?: boolean;
};
export function cardMaterial(finish: CardFinish) {
  const { rarity } = finish;
  const prism = prismFor(finish);
  if (prism) return prismInks[prism];
  return cardFinishes[rarity];
}
export function parseCardFinish(
  rarity: string | null,
  og: string | null,
): CardFinish {
  return {
    rarity:
      rarity && Object.hasOwn(cardFinishes, rarity)
        ? (rarity as CardRarity)
        : 'unclassified',
    og: og === '1',
  };
}
export type CardPose = { x: number; y: number };
export const clampPose = (value: number) => Math.max(-1, Math.min(1, value));
export function loopPose(progress: number): CardPose {
  const angle = progress * Math.PI * 2;
  return { x: Math.sin(angle) * 0.85, y: Math.cos(angle) * 0.65 };
}

// The same inks drive the web face, downloaded print and rotating foil.
// Pastel stock sits behind dark type. Only the trim gets full-strength colour.
export const prismInks = {
  collector: {
    foil: 1,
    sheen: 0.94,
    facets: 3,
    label: 'Blue & gold prismatic foil',
    edge: '#176aff, #40edff, #fff, #ffdf28, #ffac38, #ff91dc, #8168ff, #18cfff, #fff, #ffea57, #176aff',
    stock:
      '#8dbaff, #86f8ff, #fff, #fff18c, #ffce82, #ffb9e7, #c5baff, #85ebff, #fff, #fff095, #8dbaff',
  },
  og: {
    foil: 0.82,
    sheen: 0.8,
    facets: 2,
    label: 'OG opal foil',
    edge: '#ffbf35, #fff8bf, #00eec4, #4884ff, #ff86de, #fff, #ffa62b, #fff879, #41eddd, #ff98ca, #ffbf35',
    stock:
      '#ffe286, #fff8cd, #81faed, #b3cbff, #ffb6df, #fff, #ffd481, #feffa9, #8af0de, #ffc3eb, #ffe286',
  },
  epic: {
    foil: 0.91,
    sheen: 0.86,
    facets: 2,
    label: 'Epic prismatic foil',
    edge: '#843aff, #ef74ff, #fff, #35eaff, #5069ff, #b363ff, #ff51ab, #ffc989, #fff, #24e7fc, #843aff',
    stock:
      '#cfafff, #ffb1f6, #fff, #85f9ff, #a7bcff, #d4a1ff, #ffa6de, #ffddb0, #fff, #88f5ff, #cfafff',
  },
  legendary: {
    foil: 1,
    sheen: 0.94,
    facets: 3,
    label: 'Legendary aurora foil',
    edge: '#ff9415, #fff257, #fff, #22efeb, #9171ff, #ff7bb3, #ffbc08, #fff, #ffe343, #ff7f32, #fff0a6, #ff9415',
    stock:
      '#ffcc65, #fff796, #fff, #80f8ee, #cfb7ff, #ffb4cc, #ffd04d, #fff, #fff486, #ffbf88, #fff6c4, #ffcc65',
  },
} as const;
export function prismFor(finish: CardFinish) {
  if (finish.trophy) return null;
  if (finish.collector) return 'collector';
  if (finish.legendary || finish.rarity === 'legendary') return 'legendary';
  if (finish.rarity === 'epic') return 'epic';
  return finish.og ? 'og' : null;
}
