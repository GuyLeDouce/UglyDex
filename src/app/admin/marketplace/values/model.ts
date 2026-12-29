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
export function model(settings: string) {
  const params = settings.split(',').map(Number);
  if (
    params.length !== 10 ||
    params.some((n) => !Number.isFinite(n) || n < 0) ||
    !params[8] ||
    !params[9]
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
        const price =
          name === 'Legend'
            ? params[8]
            : Math.round((base + (cap - base) * rarity ** params[9]) / 100) *
              100;
        return { name, value, count, price };
      })
      .sort((a, b) => b.price - a.price || a.value.localeCompare(b.value));
    return { name, entries, lookup: new Map(entries.map((e) => [e.value, e])) };
  });
  const rows = tokens.map((token) => {
    const parts = groups
      .filter((g) => (g.name === 'Legend') === token.legendary)
      .map((g) => g.lookup.get(token.traits[g.name].trim())!);
    return {
      id: token.tokenId,
      tier: token.rarityTier,
      parts,
      total: parts.reduce((sum, p) => sum + p.price, 0),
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
  };
}
