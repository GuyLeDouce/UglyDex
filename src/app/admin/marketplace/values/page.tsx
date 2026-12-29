import Link from 'next/link';
import { notFound } from 'next/navigation';
import { adminActor } from '@/server/admin';
import { model } from './model';
import './values.css';
export const dynamic = 'force-dynamic';
const f = (x: number) => x.toLocaleString('en-CA');
export default async function Values({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await adminActor())?.startsWith('collector:')) notFound();
  const settings = process.env.ADMIN_TRAIT_VALUATION;
  if (!settings) notFound();
  const { rows, entries, benchmarks, names, exponent } = model(settings);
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
      <p>OWNER PREVIEW · NO LIVE PRICE CHANGES</p>
      <h1>What’s my Squig worth?</h1>
      <p>
        Each trait has one $SNOOZE value across the entire collection. Legends
        receive one flat value. Maw rank and marketplace tiers have no effect.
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
              Squig #{id} <strong>{f(row.total)} $SNOOZE</strong>
            </h2>
            <table>
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Trait</th>
                  <th>Count</th>
                  <th>$SNOOZE</th>
                </tr>
              </thead>
              <tbody>
                {row.parts.map((p) => (
                  <tr key={p.name}>
                    <td>{p.name}</td>
                    <td>{p.value}</td>
                    <td>{f(p.count)}</td>
                    <td>{f(p.price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <p>Enter a valid token ID.</p>
        )}
      </section>
      <h2>Price comparison</h2>
      <p>
        Across {f(rows.length)} catalog entries. Old prices are $CHARM reference
        numbers. No exchange rate is implied.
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
          Counts use the original catalog, excluding Legends from regular
          categories. Each category has a minimum and maximum price. The most
          common trait takes the minimum, the rarest takes the maximum. Other
          values use the following formula, rounded to the nearest 100.
        </p>
        <code>
          minimum + (maximum − minimum) × [log(most common count / trait count)
          ÷ log(most common count / rarest count)] ^ {exponent}
        </code>
        <p>
          Category ranges reflect the priority of Status, Type, Special and then
          the other six categories. An absent Special adds zero. The OG premium
          is a design choice. No bonus applies for combining rare traits.
        </p>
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
              <th>$SNOOZE</th>
            </tr>
          </thead>
          <tbody>
            {matches.map((p) => (
              <tr key={p.name + p.value}>
                <td>{p.name}</td>
                <td>{p.value}</td>
                <td>{f(p.count)}</td>
                <td>{f(p.price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
