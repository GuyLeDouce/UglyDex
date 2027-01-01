// Isolated Model B fixtures. No wallet, marketplace, or DRIP dependencies.
export const pool = [1264, 1700, 1994, 88];
export const tiers = ['1–5', '6–15', '16–30', '31–50', '51–100', '101+'];
export const fee = 15000;
export const levels = ['Common', 'Uncommon', 'Rare', 'Legendary'];
export const prizes = [
  { level: 0, weight: 350, amount: 5000 },
  { level: 0, weight: 300, amount: 15000 },
  { level: 0, weight: 150, amount: 0 },
  { level: 1, weight: 110, amount: 30000 },
  { level: 1, weight: 50, amount: 50000 },
  { level: 2, weight: 20, amount: 100000 },
  { level: 2, weight: 15, amount: -1 },
  { level: 3, weight: 4, amount: 250000 },
  { level: 3, weight: 1, amount: -1 },
];
export const money = (n: number) => n.toLocaleString('en-US') + ' $CHARM';
export const fresh = (limit = 6) => ({
  balance: 120000,
  limit,
  left: limit,
  free: false,
  stock: [...pool],
});
export type Game = ReturnType<typeof fresh>;
export function available(game: Game, level: number) {
  return game.stock.filter((id) => (level === 3 ? id === 88 : id !== 88));
}
export function label(i: number, g: Game) {
  const { level, amount } = prizes[i];
  if (amount === 0) return 'Free respin';
  if (amount > 0) return money(amount);
  return available(g, level).length
    ? 'Squig under ' + (level === 2 ? '100K' : '200K')
    : money(prizes[i - 1].amount) + ' (pool empty)';
}
export function draw(random = Math.random(), table = prizes) {
  let roll = Math.floor(random * 1000);
  return table.findIndex((p) => (roll -= p.weight) < 0);
}
export function spin(g: Game, index: number, random = Math.random()) {
  if (!g.free && (!g.left || g.balance < fee)) return null;
  const { level, amount } = prizes[index];
  const eligible = available(g, level);
  const token =
    amount < 0 ? eligible[Math.floor(random * eligible.length)] : undefined;
  const value = amount < 0 ? (token ? 0 : prizes[index - 1].amount) : amount;
  const cost = g.free ? 0 : fee;
  const next = {
    ...g,
    left: g.left - (g.free ? 0 : 1),
    free: amount === 0,
    balance: g.balance - cost + value,
    stock: g.stock.filter((id) => id !== token),
  };
  return {
    next,
    level,
    token,
    cost,
    value,
    title: token ? 'Squig #' + token : label(index, g),
  };
}

// Unlimited means no monthly cap. The monthly free spin and NFT stock
// belong to Model B and must survive a switch to this table.
export const charmFee = 500;
export const charmPrizes = [
  { level: 0, weight: 450, amount: 100 },
  { level: 0, weight: 300, amount: 500 },
  { level: 1, weight: 200, amount: 750 },
  { level: 2, weight: 45, amount: 2000 },
  { level: 3, weight: 5, amount: 8000 },
];
export function spinCharm(g: Game, index: number): ReturnType<typeof spin> {
  if (g.balance < charmFee) return null;
  const { level, amount } = charmPrizes[index];
  return {
    next: { ...g, balance: g.balance - charmFee + amount },
    level,
    token: undefined,
    cost: charmFee,
    value: amount,
    title: money(amount),
  };
}
