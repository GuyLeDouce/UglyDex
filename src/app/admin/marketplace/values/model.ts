import { z } from 'zod';
import catalog from '../../../../../data/squigs.json';
const names = [
  'Status',
  'Type',
  'Special',
  'Background',
  'Skin',
  'Body',
  'Mouth',
  'Eyes',
  'Head',
  'Legend',
] as const;
const positive = z.number().int().positive();
const config = z.object({
  ranges: z.array(z.number().nonnegative()).length(10),
  floors: z.array(z.tuple([positive, positive])).nonempty(),
  threshold: positive,
  pair: positive,
});
type Counts = Record<string, Record<string, number>>;
const boosts = new Map([
  ['Type/Amphibian', 15000],
  ['Type/Robot', 15000],
  ['Skin/Gold', 12000],
  ['Skin/Crystal', 12000],
  ['Skin/Crystal Elf', 12000],
  ['Head/Crown', 14000],
]);
export function model(settings: string, sea?: Counts) {
  const {
    ranges: params,
    floors,
    threshold,
    pair,
  } = config.parse(JSON.parse(settings));
  if (
    !params[8] ||
    !params[9] ||
    floors.at(-1)![0] < catalog.records.length ||
    floors.some(
      ([limit, amount], i) =>
        i > 0 && (limit <= floors[i - 1][0] || amount > floors[i - 1][1]),
    )
  )
    throw Error('Invalid valuation settings');
  const tokens = catalog.records;
  const groups = names.map((name, i) => {
    const counts = new Map<string, number>();
    for (const token of tokens) {
      if (token.legendary !== (name === 'Legend')) continue;
      const v = token.traits[name].trim();
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    if (sea) {
      const normalize = (s: string) => s.trim().toLowerCase();
      const category = Object.entries(sea).find(
        ([k]) => normalize(k) === normalize(name),
      )?.[1];
      const indexed = new Map(
        Object.entries(category ?? {}).map(([k, v]) => [normalize(k), v]),
      );
      for (const value of counts.keys()) {
        const n = indexed.get(normalize(value));
        if (!n || n < 1 || !Number.isInteger(n) || n > tokens.length)
          throw Error('Incomplete OpenSea counts');
        counts.set(value, n);
      }
    }
    const top = Math.max(...counts.values()),
      bottom = Math.min(...counts.values());
    const offset = Math.min(i, 3) * 2;
    const base = params[offset],
      cap = params[offset + 1];
    const entries = [...counts]
      .map(([value, count]) => {
        const rarity =
          top === bottom ? 0 : Math.log(top / count) / Math.log(top / bottom);
        const curve =
          name === 'Legend'
            ? params[8]
            : Math.round((base + (cap - base) * rarity ** params[9]) / 100) *
              100;
        const fixed =
          name === 'Legend' || (name === 'Special' && value === 'None');
        const floor = fixed ? 0 : floors.find(([limit]) => count <= limit)![1];
        const price = fixed
          ? name === 'Legend'
            ? params[8]
            : 0
          : Math.max(curve, floor);
        return {
          name,
          value,
          count,
          price,
          rawPrice: price,
          qualifies: !fixed && count <= threshold,
        };
      })
      .sort((a, b) => b.price - a.price || a.value.localeCompare(b.value));
    return { name, entries, lookup: new Map(entries.map((e) => [e.value, e])) };
  });
  const initial = tokens.map((token) => {
    const parts = groups
      .filter((g) => (g.name === 'Legend') === token.legendary)
      .map((g) => g.lookup.get(token.traits[g.name].trim())!);
    const subtotal = parts.reduce((sum, p) => sum + p.price, 0);
    const qualifying = parts.filter((p) => p.qualifies).length;
    const pairs = qualifying < 2 ? 0 : (qualifying * (qualifying - 1)) / 2;
    const bonus = pairs * pair;
    return {
      id: token.tokenId,
      tier: token.rarityTier,
      parts,
      subtotal,
      qualifying,
      pairs,
      bonus,
      total: subtotal + bonus,
    };
  });

  // Scale only trait contributions. Keep the pair reward fixed and OGs
  // at least 120k above the equivalent Reloaded combination.
  const regular = initial.filter((r) => r.tier !== 'legendary');
  const minima = new Map(
    groups.map((g) => [g.name, Math.min(...g.entries.map((p) => p.price))]),
  );
  const weight = (p: (typeof regular)[number]['parts'][number]) =>
    p.name === 'Status'
      ? 0
      : p.price -
        minima.get(p.name)! +
        (boosts.get(p.name + '/' + p.value) ?? 0);
  const raw = regular.map((r) => ({
    score: r.parts.reduce((a, p) => a + weight(p), 0),
    fixed: r.bonus + (r.parts[0].value === 'OG' ? 120000 : 0),
  }));
  function bounds(scale: number) {
    const totals = raw.map((r) => r.score * scale + r.fixed);
    return [Math.min(...totals), Math.max(...totals)];
  }
  let lo = 0,
    hi = 100;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const [min, max] = bounds(mid);
    if (max - min < 470000) lo = mid;
    else hi = mid;
  }
  const round = (n: number) => Math.round(n / 100) * 100;
  for (const g of groups) {
    if (g.name === 'Legend' || g.name === 'Status') continue;
    for (const p of g.entries)
      p.price = round(weight(p) * lo) + (p.name === 'Special' ? 0 : 700);
    g.entries.sort((a, b) => b.price - a.price);
  }
  const sum = (r: (typeof regular)[number]) =>
    r.parts.slice(1).reduce((s, p) => s + p.price, 0) + r.bonus;
  const base = 30000 - Math.min(...regular.map(sum));
  if (base < 0) throw Error('Invalid pricing baseline');
  for (const p of groups[0].entries)
    p.price = base + (p.value === 'OG' ? 120000 : 0);
  const rows = initial.map((r) => {
    const subtotal = r.parts.reduce((s, p) => s + p.price, 0);
    return { ...r, subtotal, total: subtotal + r.bonus };
  });
  // Absorb the final rounding difference in the most scarce non-status
  // trait of the top combination, keeping each trait identical everywhere.
  const ranked = rows
    .filter((r) => r.tier !== 'legendary')
    .sort((a, b) => b.total - a.total);
  const diff = 500000 - ranked[0].total;
  if (diff) {
    const part = ranked[0].parts
      .slice(1)
      .filter((p) => p.price > 0)
      .sort((a, b) => a.count - b.count)[0];
    part.price += diff;
    for (const r of ranked)
      if (r.parts.includes(part)) {
        r.subtotal += diff;
        r.total += diff;
      }
  }
  const totals = ranked.map((r) => r.total);
  if (
    Math.min(...totals) !== 30000 ||
    Math.max(...totals) !== 500000 ||
    ranked.some((r) => r.parts[0].value === 'OG' && r.total < 150000)
  )
    throw Error('Invalid collection bounds');
  const benchmarks = Object.entries({
    common: 20000,
    uncommon: 30000,
    rare: 90000,
    epic: 250000,
    legendary: params[8],
  }).map(([tier, target]) => {
    const totals = rows
      .filter((r) => r.tier === tier)
      .map((r) => r.total)
      .sort((a, b) => a - b);
    const n = totals.length;
    return {
      tier,
      target,
      n,
      median: (totals[Math.floor(n / 2)] + totals[Math.floor((n - 1) / 2)]) / 2,
      min: totals[0],
      max: totals[n - 1],
    };
  });
  return {
    rows,
    benchmarks,
    source: sea ? 'OpenSea' : 'Catalog',
    entries: groups.flatMap((g) => g.entries),
    names,
    exponent: params[9],
    floors,
    threshold,
    pair,
  };
}

let cached: { counts: Counts; expires: number } | undefined;
export async function valuation(settings: string) {
  const key = process.env.OPENSEA_API_KEY?.trim();
  if (key) {
    if (cached && cached.expires > Date.now())
      return model(settings, cached.counts);
    try {
      const res = await fetch(
        'https://api.opensea.io/api/v2/traits/squigs-reloaded',
        {
          headers: { 'x-api-key': key, Accept: 'application/json' },
          cache: 'no-store',
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!res.ok) throw Error('Traits unavailable');
      const counts = z
        .record(z.string(), z.record(z.string(), z.number()))
        .parse((await res.json()).counts);
      const result = model(settings, counts);
      cached = { counts, expires: Date.now() + 3600000 };
      return result;
    } catch {
      if (cached)
        return {
          ...model(settings, cached.counts),
          source: 'OpenSea (last successful sync)',
        };
    }
  }
  return {
    ...model(settings),
    source: 'Catalog fallback · OpenSea unavailable',
  };
}
