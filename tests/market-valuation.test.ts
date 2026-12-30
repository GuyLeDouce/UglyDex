import { expect, it } from 'vitest';
import { model } from '@/app/admin/marketplace/values/model';
// Deliberately synthetic amounts. Production settings stay server-side.
const settings = {
  ranges: [100, 200, 100, 300, 0, 400, 100, 200, 9000, 2],
  floors: [
    [40, 600],
    [4444, 100],
  ],
  threshold: 40,
  pair: 13,
};
it('uses inclusive supply floors, counts distinct pairs and exempts Legends', () => {
  const { rows, entries } = model(JSON.stringify(settings));
  expect(rows).toHaveLength(4444);
  expect(
    entries.find((e) => e.name === 'Special' && e.value === 'None'),
  ).toMatchObject({ price: 0, qualifies: false });
  expect(entries.find((e) => e.count === 40)).toMatchObject({
    rawPrice: 600,
    qualifies: true,
  });
  expect(rows.find((r) => r.tier === 'legendary')).toMatchObject({
    total: 9000,
    bonus: 0,
  });
  for (const [qualifying, bonus] of [
    [0, 0],
    [1, 0],
    [2, 13],
    [3, 39],
  ]) {
    const row = rows.find((r) => r.qualifying === qualifying)!;
    expect(row.bonus).toBe(bonus);
    expect(row.total).toBe(
      row.parts.reduce((sum, p) => sum + p.price, 0) + bonus,
    );
  }
});
it('rejects an incomplete floor schedule', () => {
  expect(() =>
    model(JSON.stringify({ ...settings, floors: [[100, 100]] })),
  ).toThrow();
});
it('calibrates all prices including stacking and accepts complete OpenSea counts only', () => {
  const config = JSON.stringify({ ...settings, pair: 5000 });
  const { entries, rows } = model(config);
  const regular = rows.filter((r) => r.tier !== 'legendary');
  const prices = regular.map((r) => r.total);
  expect(Math.min(...prices)).toBe(30000);
  expect(Math.max(...prices)).toBe(500000);
  expect(
    regular.every((r) => r.parts[0].value !== 'OG' || r.total >= 150000),
  ).toBe(true);
  expect(
    rows.every(
      (r) => r.total === r.bonus + r.parts.reduce((s, p) => s + p.price, 0),
    ),
  ).toBe(true);
  const counts: Record<string, Record<string, number>> = {};
  for (const p of entries)
    (counts[p.name.toLowerCase()] ??= {})[p.value.toLowerCase()] = p.count;
  expect(model(config, counts).source).toBe('OpenSea');
  delete counts.head.crown;
  expect(() => model(config, counts)).toThrow();
});
