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
    price: 600,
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
