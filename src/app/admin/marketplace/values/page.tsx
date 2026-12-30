import Link from 'next/link';
import { notFound } from 'next/navigation';
import { adminActor } from '@/server/admin';
import { valuation } from './model';
import './values.css';
export const dynamic = 'force-dynamic';
const f = (x: number) => x.toLocaleString('en-CA');
export default async function Values({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await adminActor())?.startsWith('collector:')) notFound();
  const settings = process.env.ADMIN_TRAIT_MODEL_B;
  if (!settings) notFound();
  const { rows, entries, benchmarks, names, source, threshold, pair } =
    await valuation(settings);
  const params = await searchParams;
  const id = Number(params.id ?? 1);
  const row = rows.find((r) => r.id === id);
  const q = String(params.q ?? '')
    .trim()
    .toLowerCase();
  const group = String(params.group ?? '');
  const matches = entries.filter(
    (e) => (!group || e.name === group) && e.value.toLowerCase().includes(q),
  );
  return (
    <div className="trait-review">
      <Link href="/admin/marketplace" prefetch={false}>
        ← Marketplace
      </Link>
      <p>OWNER PREVIEW · MODEL C · $CHARM</p>
      <h1>What’s my Squig worth?</h1>
      <p>
        {source} · 30,000–500,000 $CHARM before Legends. Each pair of traits
        with {threshold} copies or fewer adds {f(pair)} $CHARM. Legends receive
        one flat value. Maw rank and marketplace tiers have no effect.
      </p>
      <section>
        <form>
          <label>
            Squig ID{' '}
            <input
              name="id"
              type="number"
              required
              min="1"
              max="4444"
              defaultValue={id || 1}
            />
          </label>
          <button>Look up</button>
        </form>
        {row ? (
          <>
            <h2>
              Squig #{id} <strong>{f(row.total)} $CHARM</strong>
            </h2>
            <table>
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Trait</th>
                  <th>Count</th>
                  <th>$CHARM</th>
                </tr>
              </thead>
              <tbody>
                {row.parts.map((p) => (
                  <tr key={p.name}>
                    <td>{p.name}</td>
                    <td>
                      {p.value}
                      {p.qualifies && (
                        <strong title="Qualifies for stacking"> ★</strong>
                      )}
                    </td>
                    <td>
                      {f(p.count)} ·{' '}
                      {((100 * p.count) / rows.length).toFixed(2)}%
                    </td>
                    <td>{f(p.price)}</td>
                  </tr>
                ))}
              </tbody>
              {row.tier !== 'legendary' && (
                <tfoot>
                  <tr>
                    <td colSpan={3}>Trait subtotal</td>
                    <td>{f(row.subtotal)}</td>
                  </tr>
                  <tr>
                    <td colSpan={3}>
                      Stacking bonus · {row.qualifying} qualifying · {row.pairs}{' '}
                      {row.pairs === 1 ? 'pair' : 'pairs'}
                    </td>
                    <td>+{f(row.bonus)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
            {row.tier !== 'legendary' && (
              <p>★ marks a qualifying trait. Each distinct pair counts once.</p>
            )}
          </>
        ) : (
          <p>Enter a valid token ID.</p>
        )}
      </section>
      <h2>Price comparison</h2>
      <p>
        Across {f(rows.length)} catalog entries. All values are in $CHARM.
        Published prices can be adjusted separately.
      </p>
      <section>
        <table>
          <thead>
            <tr>
              <th>Old tier</th>
              <th>Count</th>
              <th>Old price</th>
              <th>New median</th>
              <th>New range</th>
            </tr>
          </thead>
          <tbody>
            {benchmarks.map((b) => (
              <tr key={b.tier}>
                <td>{b.tier}</td>
                <td>{f(b.n)}</td>
                <td>{b.tier === 'legendary' ? '—' : f(b.target)}</td>
                <td>{f(b.median)}</td>
                <td>
                  {f(b.min)} – {f(b.max)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <details>
        <summary>How the values work</summary>
        <p>
          We use trait supply from Squigs Reloaded on OpenSea. When unavailable,
          we label the backup source above. Rarity is measured within each
          category on a logarithmic curve with scarcity floors. Amphibian and
          Robot types, Crystal, Crystal Elf and Gold skins, and Crown receive
          extra weight.
        </p>
        <p>
          We scale the trait values across the collection to reach the price
          range after stacking. OG status adds 120,000 over Reloaded. Each pair
          of qualifying traits adds {f(pair)} $CHARM. An absent Special adds
          zero. Legends have a fixed price.
        </p>
        <p>★ marks traits that qualify for the stacking bonus.</p>
      </details>
      <h2>Trait directory</h2>
      <form action="#directory">
        <input type="hidden" name="id" value={row?.id ?? 1} />
        <select name="group" aria-label="Category" defaultValue={group}>
          <option value="">All categories</option>
          {names.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <input
          name="q"
          aria-label="Trait name"
          placeholder="Search traits"
          defaultValue={q}
        />
        <button>Filter</button>
      </form>
      <p id="directory">
        {matches.length} of {entries.length} traits
      </p>
      <section>
        <table>
          <thead>
            <tr>
              <th>Category</th>
              <th>Trait</th>
              <th>Count</th>
              <th>$CHARM</th>
            </tr>
          </thead>
          <tbody>
            {matches.map((p) => (
              <tr key={p.name + p.value}>
                <td>{p.name}</td>
                <td>
                  {p.value}
                  {p.qualifies && (
                    <strong title="Qualifies for stacking"> ★</strong>
                  )}
                </td>
                <td>
                  {f(p.count)} · {((100 * p.count) / rows.length).toFixed(2)}%
                </td>
                <td>{f(p.price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
