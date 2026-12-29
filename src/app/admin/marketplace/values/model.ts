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
export function model(settings: string) {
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
          qualifies: !fixed && count <= threshold,
        };
      })
      .sort((a, b) => b.price - a.price || a.value.localeCompare(b.value));
    return { name, entries, lookup: new Map(entries.map((e) => [e.value, e])) };
  });
  const rows = tokens.map((token) => {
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
    entries: groups.flatMap((g) => g.entries),
    names,
    exponent: params[9],
    floors,
    threshold,
    pair,
  };
}
