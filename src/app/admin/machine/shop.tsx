import { mods, modify, money, type Game } from './demo';
export function Shop({
  game,
  id,
  change,
  art,
  pool,
}: {
  game: Game;
  id: number;
  change: (fn: (d: Game) => void) => void;
  art: Record<string, string>;
  pool: number[];
}) {
  const p = game.players[id];
  return (
    <>
      <p aria-live="polite">
        Demo {id + 1} · {money(p.balance)} · {p.owned.length} unlocked
      </p>
      <p>
        Buy once to equip. Switch for free. Skins and capsule finishes replace
        others of the same kind. Cosmetics never change odds.
      </p>
      {mods.map(([title, cost, hint], i) => {
        const active = p.equipped.includes(i),
          owned = p.owned.includes(i),
          locked = !cost && !p.founder;
        return (
          <div key={title}>
            <button
              className="mod49"
              aria-pressed={active}
              disabled={locked || (!owned && cost > p.balance)}
              onClick={() => change((d) => modify(d, id, i))}
            >
              <i
                aria-hidden="true"
                style={{ backgroundImage: 'url(' + art[pool[i]] + ')' }}
              />
              <span>
                {title}
                <small>{hint}</small>
              </span>
              <b>
                {locked
                  ? 'Founders only'
                  : active
                    ? 'Unequip'
                    : owned || !cost
                      ? 'Equip'
                      : (p.balance < cost ? 'Need ' : 'Buy ') +
                        cost / 1000 +
                        'K'}
              </b>
            </button>
            {i === 5 && active && (
              <div className="faces49">
                {pool.map((n) => (
                  <button
                    key={n}
                    aria-label={'Use Squig #' + n}
                    aria-pressed={p.portrait === n}
                    style={{ backgroundImage: 'url(' + art[n] + ')' }}
                    onClick={() =>
                      change((d) => {
                        d.players[id].portrait = n;
                      })
                    }
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
