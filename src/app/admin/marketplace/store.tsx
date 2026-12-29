'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import type { MarketSnapshot } from '@/server/claim-portal';
import { SQUIGS_CONTRACT } from '@/domain/validation';
import { resolveAsset, squigArtwork } from '@/domain/assets';
import './store.css';
type Item = MarketSnapshot['items'][number];
const endpoint = '/api/admin/marketplace';
const fmt = (n: number) => n.toLocaleString('en-CA');
const link = (s: string | null) => (s?.startsWith('https://') ? s : undefined);
const statuses: Record<string, string> = {
  reserved: 'Payment processing',
  web_payment: 'Payment under review',
  paid_pending_delivery: 'Awaiting delivery',
  delivered: 'Delivered',
  expired: 'Expired',
  failed_thread: 'Cancelled before payment',
};
export function Artwork({
  item,
}: {
  item: Pick<Item, 'image' | 'token' | 'name' | 'contract'>;
}) {
  const [failed, setFailed] = useState(false);
  const src =
    (item.contract === SQUIGS_CONTRACT
      ? resolveAsset(squigArtwork(Number(item.token)))
      : null) || link(item.image);
  return (
    <div className="mm-art">
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt={item.name}
          loading="lazy"
          src={src}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <strong>#{item.token.slice(0, 6)}</strong>
      )}
      <span>#{item.token.slice(0, 12)}</span>
    </div>
  );
}
export default function Store() {
  const [data, set] = useState<MarketSnapshot>();
  const [category, filter] = useState('All');
  const [affordable, limit] = useState(false);
  const [notice, say] = useState('');
  const [error, warn] = useState('');
  const [busy, wait] = useState(false);
  const [loading, spin] = useState(true);
  const [selection, choose] = useState<{
    item: Item;
    wallet: string;
    requestId: string;
  }>();
  const modal = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++seq.current;
    spin(true);
    try {
      const res = await fetch(endpoint, { cache: 'no-store' });
      if (!res.ok) throw Error();
      const next = (await res.json()) as MarketSnapshot;
      if (seq.current === id) {
        set(next);
        warn('');
      }
    } catch {
      if (seq.current === id)
        warn('Live stock unavailable. Refresh before buying.');
    } finally {
      if (seq.current === id) spin(false);
    }
  }, []);
  useEffect(() => {
    const initial = setTimeout(refresh, 0);
    const t = setInterval(() => {
      if (!lock.current && !document.hidden) void refresh();
    }, 30000);
    return () => {
      clearTimeout(initial);
      clearInterval(t);
    };
  }, [refresh]);
  async function buy() {
    if (!selection || lock.current || error) return;
    lock.current = true;
    wait(true);
    say('');
    seq.current++;
    const { item, wallet, requestId } = selection;
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          item: item.key,
          price: item.price,
          wallet,
          requestId,
        }),
      });
      if (!res.ok) throw Error();
      say((await res.json()).message);
    } catch {
      say(
        'Could not confirm the result. Check My Orders and Discord before retrying.',
      );
    } finally {
      modal.current?.close();
      choose(undefined);
      await refresh();
      lock.current = false;
      wait(false);
    }
  }
  const balance = data?.balance ?? null;
  const items = data?.items.filter(
    (i) =>
      (category === 'All' || category === i.collection) &&
      (!affordable || (i.remaining > 0 && i.price <= (balance ?? -1))),
  );
  return (
    <div className="mm">
      <header>
        <div>
          <small>ADMIN PREVIEW · LIVE INVENTORY</small>
          <h1>Malformed Marketplace</h1>
          <p>Choose the exact NFT you want. Each listing is for one token.</p>
        </div>
        <aside>
          Available balance<b>{balance === null ? '—' : fmt(balance)} $CHARM</b>
          <a href="#orders">My orders ↓</a>
        </aside>
      </header>
      <nav>
        <select
          aria-label="Reward category"
          onChange={(e) => filter(e.target.value)}
        >
          {['All', ...new Set(data?.items.map((i) => i.collection) ?? [])].map(
            (v) => (
              <option key={v}>{v}</option>
            ),
          )}
        </select>
        <label>
          <input
            type="checkbox"
            checked={affordable}
            onChange={(e) => limit(e.target.checked)}
          />{' '}
          In stock & affordable
        </label>
        <button disabled={busy || loading} onClick={() => void refresh()}>
          {loading ? 'Updating…' : 'Refresh'}
        </button>
      </nav>
      <p>
        Delivery is manual. Track your order in your private Discord thread.
      </p>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {data && !data.wallets.length && (
        <p>Link a verified Ethereum wallet to check out.</p>
      )}
      {data && balance === null && (
        <p>DRIP balance unavailable. Checkout paused.</p>
      )}
      {items?.length === 0 && (
        <p>
          {data?.items.length
            ? 'No NFTs match your filters.'
            : 'No NFTs have been published yet.'}
        </p>
      )}
      <section className="mm-grid">
        {items?.map((item) => {
          const short = item.price - (balance ?? 0);
          return (
            <article key={item.key}>
              <Artwork item={item} />
              <h2>{item.name}</h2>
              <a
                href={`https://etherscan.io/nft/${item.contract}/${item.token}`}
                target="_blank"
                rel="noreferrer"
              >
                Verify NFT ↗
              </a>
              <b>{fmt(item.price)} $CHARM</b>
              <button
                disabled={
                  !!error ||
                  busy ||
                  !data?.wallets.length ||
                  balance === null ||
                  !item.remaining ||
                  short > 0
                }
                onClick={() => {
                  choose({
                    item,
                    wallet: data!.wallets[0],
                    requestId: crypto.randomUUID(),
                  });
                  modal.current?.showModal();
                }}
              >
                {!item.remaining
                  ? 'Sold out'
                  : balance === null
                    ? 'Unavailable'
                    : short > 0
                      ? fmt(short) + ' short'
                      : 'Review purchase'}
              </button>
            </article>
          );
        })}
      </section>
      <h2 id="orders">My orders</h2>
      <p>Latest 100 purchases and attempts across Discord and UglyDex</p>
      {data && !data.orders.length && <p>No orders yet.</p>}
      {data?.orders.map((o) => (
        <article className="mm-order" key={o.id}>
          <div>
            <small>
              #{o.id} · {new Date(o.date).toLocaleString()}
            </small>
            <h3>
              {o.name} · {fmt(o.price)} $CHARM
            </h3>
            <code>{o.wallet}</code>
          </div>
          <div>
            <b>{statuses[o.status] ?? 'Requires attention'}</b>
            {link(o.thread) && (
              <a target="_blank" rel="noreferrer" href={link(o.thread)}>
                Discord thread ↗
              </a>
            )}
            {link(o.reward) && (
              <a target="_blank" rel="noreferrer" href={link(o.reward)}>
                View NFT ↗
              </a>
            )}
            {link(o.image) && (
              <a target="_blank" rel="noreferrer" href={link(o.image)}>
                Artwork ↗
              </a>
            )}
          </div>
        </article>
      ))}
      <dialog
        ref={modal}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        aria-label="Confirm purchase"
      >
        {selection && (
          <>
            <small>LIVE PURCHASE</small>
            <h2>{selection.item.name}</h2>
            <code>{selection.item.contract}</code>
            <p>
              This spends real $CHARM and opens a private Discord thread.
              Confirming delivery in Discord posts the normal announcement.
            </p>
            <label>
              Delivery wallet
              <select
                disabled={busy}
                value={selection.wallet}
                onChange={(e) =>
                  choose({ ...selection, wallet: e.target.value })
                }
              >
                {data?.wallets.map((w) => (
                  <option key={w}>{w}</option>
                ))}
              </select>
            </label>
            <code>{selection.wallet}</code>
            <p>
              Balance after purchase ·{' '}
              {fmt((balance ?? 0) - selection.item.price)} $CHARM
            </p>
            <nav>
              <button disabled={busy} onClick={() => modal.current?.close()}>
                Cancel
              </button>
              <button
                disabled={
                  busy ||
                  !!error ||
                  balance === null ||
                  balance < selection.item.price ||
                  !data?.wallets.includes(selection.wallet) ||
                  !data.items.some(
                    (i) =>
                      i.key === selection.item.key &&
                      i.remaining &&
                      i.price === selection.item.price,
                  )
                }
                onClick={() => void buy()}
              >
                {busy
                  ? 'Processing…'
                  : 'Spend ' + fmt(selection.item.price) + ' $CHARM'}
              </button>
            </nav>
          </>
        )}
      </dialog>
    </div>
  );
}
