import { pool, styleMachine, styles, type Game } from './demo';

export function Cabinet({
  game,
  id,
  art,
  change,
}: {
  game: Game;
  id: number;
  art: Record<string, string>;
  change: (fn: (d: Game) => void) => void;
}) {
  const p = game.players[id];
  const badges = [
    ['Founding Malfunctions', 'Pre-launch holder', p.founder],
    ['First crack', 'Open a capsule', p.turns > 0],
    ['Ten deep', 'Play ten turns', p.turns >= 10],
    ['Royal mess', 'Open a Legendary', p.legend],
    ['Eye on the prize', 'Hit a jackpot', p.jackpot],
    ['Vault raider', 'Redeem a Squig', p.redemptions > 0],
    ['Full tilt', 'Play 100 turns', p.turns >= 100],
  ] as const;
  return (
    <>
      <p>
        Machine badges · {badges.filter((b) => b[2]).length} / {badges.length} ·{' '}
        {p.turns} spins
      </p>
      <div className="v47badges">
        {badges.map(([name, hint, earned], i) => (
          <div key={name} data-won={earned}>
            <span style={{ backgroundImage: 'url("' + art[pool[i]] + '")' }} />
            <b>{name}</b>
            <small>{earned ? 'Collected' : hint}</small>
          </div>
        ))}
      </div>
      <h3>Cabinet finishes · {p.symbols} SQUIG</h3>
      <p>
        Spend one symbol to unlock a finish for this demo profile. Switch owned
        finishes for free. No NFT or redemption slot is used.
      </p>
      {['Original', ...styles].map((name, i) => {
        const n = i - 1,
          owned = n === -1 || p.styles.includes(n),
          active = p.style === n;
        return (
          <button
            className="v47finish"
            key={name}
            data-finish={n}
            aria-pressed={active}
            disabled={active || (!owned && !p.symbols)}
            onClick={() => change((d) => styleMachine(d, id, n))}
          >
            <span>{name}</span>
            <b>{active ? 'Equipped' : owned ? 'Equip' : 'Spend 1 SQUIG'}</b>
          </button>
        );
      })}
    </>
  );
}
