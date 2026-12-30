'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { InventorySnapshot } from '@/server/claim-portal';
import { Artwork } from '../store';
import '../store.css';
type Asset = InventorySnapshot['items'][number];
const fmt = (n: number) => n.toLocaleString('en-CA');
const endpoint = '/api/admin/marketplace?view=inventory';
export default function Inventory() {
  const [data, set] = useState<InventorySnapshot>();
  const [status, filter] = useState('All');
  const [query, search] = useState('');
  const [msg, say] = useState('');
  const [busy, wait] = useState(false);
  const lock = useRef(false);
  const [order, sort] = useState('Token ID');
  const load = useCallback(
    async (
      cmd?:
        | { action: 'sync' }
        | { action: 'edit'; key: string; price: number; publish: boolean },
    ) => {
      if (lock.current) return;
      lock.current = true;
      wait(true);
      say('');
      try {
        const r = await fetch(
          endpoint,
          cmd
            ? {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(cmd),
              }
            : { cache: 'no-store' },
        );
        if (!r.ok) throw Error();
        const next = (await r.json()) as InventorySnapshot;
        set(next);
        say(next.message);
      } catch {
        say(
          'Could not confirm the update. Reload saved inventory before trying again.',
        );
      } finally {
        wait(false);
        lock.current = false;
      }
    },
    [],
  );
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  const items = data?.items ?? [];
  const listed = items.filter((i) => i.state === 'listed');
  const priced = items.filter((i) => i.value !== null);
  const visible = items.filter(
    (i) =>
      (status === 'All' ||
        status === i.state ||
        (status === 'Other collections' && i.value === null) ||
        (status === 'Orders' && !['listed', 'private'].includes(i.state))) &&
      [i.name, i.contract, i.token, ...i.parts.map((p) => p.value)]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase().trim().replace(/^#/, '')),
  );
  if (order === 'Highest value')
    visible.sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  if (order === 'Lowest value')
    visible.sort((a, b) => (a.value ?? Infinity) - (b.value ?? Infinity));
  return (
    <div className="mm mm-wallet">
      <nav>
        <Link href="/admin/marketplace" prefetch={false}>
          Buyer preview ↗
        </Link>
        <Link href="/admin/marketplace/values" prefetch={false}>
          Trait values ↗
        </Link>
      </nav>
      <header>
        <div>
          <small>OWNER ONLY · ETHEREUM</small>
          <h1>Wallet inventory</h1>
          {data && (
            <a
              href={
                'https://etherscan.io/address/' + data.wallet + '#nfttransfers'
              }
              target="_blank"
              rel="noreferrer"
            >
              {data.wallet} ↗
            </a>
          )}
          <p>
            {data?.refreshed
              ? 'Last wallet scan · ' +
                new Date(data.refreshed).toLocaleString()
              : 'Refresh to import holdings.'}
          </p>
        </div>
        <button disabled={busy} onClick={() => void load({ action: 'sync' })}>
          {busy ? 'Updating…' : 'Refresh holdings'}
        </button>
      </header>
      <p>
        New arrivals stay private. Publish to the admin buyer preview only. One
        unit per listing. No automatic NFT transfers.
      </p>
      {msg && (
        <p role="status">
          {msg}{' '}
          <button disabled={busy} onClick={() => void load()}>
            Reload saved inventory
          </button>
        </p>
      )}
      {data && (
        <>
          <div className="mm-stats">
            <aside>
              Wallet holdings<b>{fmt(items.length)} token IDs</b>
              {items.length - priced.length} without trait values
            </aside>
            <aside>
              {data.source} · Model C · {priced.length} Squigs
              <b>
                {fmt(priced.reduce((s, i) => s + (i.value ?? 0), 0))} $CHARM
              </b>
              Includes {fmt(priced.reduce((s, i) => s + i.bonus, 0))} in
              stacking bonuses
            </aside>
            <aside>
              Listed · {listed.length} NFTs
              <b>
                {fmt(listed.reduce((s, i) => s + (i.price ?? 0), 0))} $CHARM
              </b>
              At your sale prices
            </aside>
          </div>
          <nav>
            <input
              type="search"
              placeholder="ID, collection, trait or contract"
              aria-label="Search holdings"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <select
              aria-label="Listing state"
              onChange={(e) => filter(e.target.value)}
            >
              {['All', 'private', 'listed', 'Orders', 'Other collections'].map(
                (x) => (
                  <option key={x}>{x}</option>
                ),
              )}
            </select>
            <select
              aria-label="Sort inventory"
              onChange={(e) => sort(e.target.value)}
            >
              {['Token ID', 'Highest value', 'Lowest value'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            {visible.length} results
          </nav>
          <section className="mm-grid">
            {visible.map((i) => (
              <Card
                key={i.key}
                item={i}
                busy={busy}
                save={(price, publish) =>
                  void load({ action: 'edit', key: i.key, price, publish })
                }
              />
            ))}
          </section>
          {!visible.length && (
            <p>
              {items.length
                ? 'No matching holdings.'
                : 'No holdings in the saved inventory.'}
            </p>
          )}
        </>
      )}
    </div>
  );
}
function Card({
  item: i,
  busy,
  save,
}: {
  item: Asset;
  busy: boolean;
  save: (price: number, publish: boolean) => void;
}) {
  const [input, setPrice] = useState(String(i.price ?? i.value ?? ''));
  const price = Number(input);
  const valid = Number.isInteger(price) && price > 0 && price <= 2147483647;
  const active = i.state === 'listed';
  return (
    <article>
      <Artwork item={i} />
      <small>
        {i.state.toUpperCase().replaceAll('_', ' ')} · {i.standard} ×{' '}
        {i.quantity}
      </small>
      <h2>{i.name}</h2>
      <a
        href={`https://etherscan.io/nft/${i.contract}/${i.token}`}
        target="_blank"
        rel="noreferrer"
      >
        {i.contract.slice(0, 8)}…{i.contract.slice(-6)} ↗
      </a>
      {i.value !== null ? (
        <details>
          <summary>Model C · {fmt(i.value)} $CHARM</summary>
          {i.parts.map((p) => (
            <div key={p.name}>
              {p.name} · {p.value}
              {p.qualifies ? ' ★' : ''} <b>{fmt(p.price)}</b>
            </div>
          ))}
          {i.qualifying > 0 && (
            <p>
              ★ {i.qualifying} qualifying · {fmt(i.subtotal!)} traits +{' '}
              {fmt(i.bonus)} stacking bonus
            </p>
          )}
          <Link
            href={'/admin/marketplace/values?id=' + i.token}
            prefetch={false}
          >
            View valuation →
          </Link>
        </details>
      ) : (
        <p>No Squig trait value. Verify the collection before listing.</p>
      )}
      {['ERC721', 'ERC1155'].includes(i.standard) ? (
        active || i.state === 'private' ? (
          <>
            <label>
              Sale price · $CHARM
              <input
                type="number"
                min="1"
                step="1"
                max="2147483647"
                disabled={busy}
                value={input}
                onChange={(e) => setPrice(e.target.value)}
              />
            </label>
            {i.value !== null && price !== i.value && (
              <button
                className="secondary"
                disabled={busy}
                onClick={() => setPrice(String(i.value))}
              >
                Use Model C · {fmt(i.value)}
              </button>
            )}
            {active && <small>Listed at {fmt(i.price!)} $CHARM</small>}
            <button disabled={!valid || busy} onClick={() => save(price, true)}>
              {active ? 'Update listing' : 'Publish'}
            </button>
            <button
              className="secondary"
              disabled={busy || (!active && !valid)}
              onClick={() => save(active ? i.price! : price, false)}
            >
              {active ? 'Unpublish' : 'Save privately'}
            </button>
          </>
        ) : (
          <p>Locked to an order. Follow up in Discord.</p>
        )
      ) : (
        <p>View only · unsupported token standard.</p>
      )}
    </article>
  );
}
