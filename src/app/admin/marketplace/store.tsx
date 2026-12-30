'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import type { MarketSnapshot } from '@/server/claim-portal';
import { SQUIGS_CONTRACT } from '@/domain/validation';
import { resolveAsset, squigArtwork } from '@/domain/assets';
import Image from 'next/image';
import { artworkUrl } from '@/domain/artwork-delivery';
import './store.css';
import './stall.css';
type Item = MarketSnapshot['items'][number];
type Offer = Item | NonNullable<MarketSnapshot['custom']>;
function Examples() {
  return (
    <div className="custom-art">
      {[
        [
          'Samurai Panduh',
          'bafybeidaza62gccnyufqixwiu5yztinkqunwkdkixbonzaic2m7uqrwzvm',
        ],
        [
          'Mysterious Bun',
          'bafybeiaiit342kje56ufzwcobbvv745fuzqzvghdfzh7moihpwqzywznja',
        ],
      ].map(([name, cid]) => (
        <Image
          unoptimized
          width={200}
          height={200}
          key={name}
          src={'https://gateway.pinata.cloud/ipfs/' + cid}
          alt={name}
        />
      ))}
    </div>
  );
}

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
function Coin() {
  return (
    <Image
      unoptimized
      width={28}
      height={28}
      src="/claim/charm-coin.webp"
      alt=""
    />
  );
}
function Portrait({ item, large = false }: { item: Item; large?: boolean }) {
  const [index, fail] = useState(0);
  const paths = [
    ...(item.contract === SQUIGS_CONTRACT
      ? [
          artworkUrl(Number(item.token), large ? 768 : 384),
          resolveAsset(squigArtwork(Number(item.token))),
        ]
      : []),
    link(item.image),
  ].filter(Boolean);
  const src = paths[index];
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      alt={item.name}
      src={src}
      loading={large ? 'eager' : 'lazy'}
      referrerPolicy="no-referrer"
      onError={() => fail((v) => v + 1)}
    />
  ) : (
    <span>Art unavailable</span>
  );
}
function Stamp({ item }: { item: Item }) {
  const get = (k: string) => item.traits.find((t) => t.key === k)?.value;
  const label = get('Legend')
    ? 'Legend'
    : get('Status') === 'OG'
      ? 'OG'
      : get('Type') || item.collection;
  return (
    <span className="stall-stamp" data-label={label}>
      {label}
    </span>
  );
}
export default function Store({
  storefront = false,
}: { storefront?: boolean } = {}) {
  const endpoint = storefront ? '/api/marketplace' : '/api/admin/marketplace';
  const [data, set] = useState<MarketSnapshot>();
  const [sort, order] = useState('default');
  const [inspected, inspect] = useState<Item>();
  const viewer = useRef<HTMLDialogElement>(null);
  const [category, filter] = useState('All');
  const [affordable, limit] = useState(false);
  const [notice, say] = useState('');
  const [error, warn] = useState('');
  const [busy, wait] = useState(false);
  const [loading, spin] = useState(true);
  const [selection, choose] = useState<{
    item: Offer;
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
        if (next.guest) limit(false);
        set(next);
        warn('');
      }
    } catch {
      if (seq.current === id)
        warn('Live stock unavailable. Refresh before buying.');
    } finally {
      if (seq.current === id) spin(false);
    }
  }, [endpoint]);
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
  const categories = Array.from(
    new Set(data?.items.map((i) => i.collection) ?? []),
  );
  const group = categories.includes(category) ? category : 'All';
  const items = data?.items.filter(
    (i) =>
      (group === 'All' || group === i.collection) &&
      (!affordable || (i.remaining > 0 && i.price <= (balance ?? -1))),
  );
  if (sort !== 'default')
    items?.sort((a, b) =>
      sort === 'low' ? a.price - b.price : b.price - a.price,
    );
  const custom = data?.custom;
  function current(item: Offer) {
    return item.key === 'custom'
      ? custom?.remaining && custom.price === item.price
      : data?.items.some(
          (i) => i.key === item.key && i.price === item.price && i.remaining,
        );
  }
  function available(item: Offer) {
    return (
      !error &&
      !busy &&
      !!data?.wallets.length &&
      balance !== null &&
      item.remaining > 0 &&
      balance >= item.price &&
      !!current(item)
    );
  }
  function review(item: Offer) {
    if (!available(item)) return;
    viewer.current?.close();
    choose({ item, wallet: data!.wallets[0], requestId: crypto.randomUUID() });
    modal.current?.showModal();
  }
  function action(item: Offer) {
    if (!current(item) || !item.remaining) return 'Unavailable';
    if (data?.guest) return 'Sign in to buy';
    if (balance === null) return 'Balance unavailable';
    if (item.price > balance) return fmt(item.price - balance) + ' short';
    if (!data?.wallets.length) return 'Link wallet first';
    return 'Review purchase';
  }
  return (
    <div className="mm stall">
      <div className="stall-sign">
        <div className="stall-scene" />
        <div className="stall-title">
          <div>
            UGLY CITY <span>✦</span> TRADING POST
          </div>
          <h1>
            Malformed <em>Marketplace</em>
          </h1>
        </div>
      </div>
      {data?.guest ? (
        <section className="stall-connect">
          <h2>Found your Ugly?</h2>
          <p>
            Sign in with Discord to spend $CHARM. You’ll need Discord tracking
            enabled and a verified Ethereum delivery wallet.
          </p>
          <form method="post" action="/api/auth/discord">
            <input type="hidden" name="destination" value="marketplace" />
            <button className="stall-buy">Sign in with Discord</button>
          </form>
          <a href="/settings/wallets">Manage wallets and Discord tracking ↗</a>
        </section>
      ) : (
        <div className="stall-wallet">
          <Coin />
          <div>
            <span>Your balance</span>
            <b>
              {balance === null ? '—' : fmt(balance)} <i>$CHARM</i>
            </b>
          </div>
          <a href="#orders">My orders ↓</a>
        </div>
      )}
      <div className="stall-bar">
        <h2>
          On the shelf <span>{items?.length ?? '…'}</span>
        </h2>
        <button
          type="button"
          disabled={busy || loading}
          onClick={() => void refresh()}
          aria-label="Refresh listings"
        >
          <span aria-hidden="true">↻</span> {loading ? 'Updating…' : 'Refresh'}
        </button>
      </div>
      <div className="stall-filters">
        {categories.length > 1 && (
          <select
            aria-label="Collection"
            value={group}
            onChange={(e) => filter(e.target.value)}
          >
            {['All', ...categories].map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All collections' : c}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="Sort listings"
          value={sort}
          onChange={(e) => order(e.target.value)}
        >
          <option value="default">Token ID</option>
          <option value="low">Price ↑</option>
          <option value="high">Price ↓</option>
        </select>
        <label>
          <input
            type="checkbox"
            disabled={!!data?.guest}
            checked={affordable}
            onChange={(e) => limit(e.target.checked)}
          />
          Within budget
        </label>
      </div>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {data && !data.guest && !data.wallets.length && (
        <p>
          <a href="/settings/wallets">
            Link a verified Ethereum wallet to check out.
          </a>
        </p>
      )}
      {data && !data.guest && balance === null && (
        <p>DRIP balance unavailable. Checkout paused.</p>
      )}
      {loading && !data && (
        <div aria-label="Loading listings" className="mm-grid">
          {[1, 2, 3, 4].map((x) => (
            <div className="stall-loading" key={x} />
          ))}
        </div>
      )}
      {items?.length === 0 && (
        <div className="stall-empty">
          <h2>
            {data?.items.length
              ? 'Nothing matches your filters.'
              : 'The shelves are empty.'}
          </h2>
          {data?.items.length ? (
            <button
              onClick={() => {
                filter('All');
                limit(false);
              }}
            >
              Clear filters
            </button>
          ) : (
            <p>Check back for the next restock.</p>
          )}
        </div>
      )}
      <section className="mm-grid">
        {items?.map((item) => (
          <article key={item.key}>
            <button
              className="stall-art"
              aria-label={'Inspect ' + item.name}
              onClick={() => {
                inspect(item);
                viewer.current?.showModal();
              }}
            >
              <Portrait item={item} />
              <Stamp item={item} />
              <span className="stall-zoom" aria-hidden="true">
                ⤢
              </span>
            </button>
            <h3>{item.name}</h3>
            <div className="stall-price">
              <Coin />
              {fmt(item.price)} <span>$CHARM</span>
            </div>
            <button
              className="stall-buy"
              disabled={!available(item)}
              onClick={() => review(item)}
            >
              {action(item)}
            </button>
          </article>
        ))}
      </section>
      {custom &&
        (!affordable ||
          (custom.remaining > 0 && custom.price <= (balance ?? -1))) &&
        group === 'All' && (
          <section className="custom-studio">
            <Examples />
            <div>
              <small>UGLY LABS ✦ 1/1 COMMISSION</small>
              <h2>Custom Squig</h2>
              <p>
                Design your own 1/1 with Ugly Labs. Samurai Panduh and
                Mysterious Bun are past commissions.
              </p>
              <div className="stall-price">
                <Coin />
                1,000,000 <span>$CHARM</span>
              </div>
              <p>
                {custom.remaining} of {custom.cap} left this month across
                UglyDex and Discord
              </p>
              <button
                className="stall-buy"
                disabled={!available(custom)}
                onClick={() => review(custom)}
              >
                {custom.remaining ? action(custom) : 'Sold out this month'}
              </button>
            </div>
          </section>
        )}
      {data && !custom && (
        <p className="stall-note">
          Custom Squig stock unavailable. Refresh to retry.
        </p>
      )}
      <p className="stall-note">
        The team delivers your NFT manually. Track it in your private Discord
        thread.
      </p>
      <dialog
        ref={viewer}
        aria-label="NFT details"
        className="stall-detail"
        onClose={() => inspect(undefined)}
      >
        {inspected && (
          <>
            <div className="stall-head">
              <h2>{inspected.name}</h2>
              <button
                aria-label="Close details"
                onClick={() => viewer.current?.close()}
              >
                ✕
              </button>
            </div>
            <div className="stall-large">
              <Portrait key={inspected.key} item={inspected} large />
            </div>
            <dl>
              {inspected.traits.map((t) => (
                <div key={t.key}>
                  <dt>{t.key}</dt>
                  <dd>{t.value}</dd>
                </div>
              ))}
            </dl>
            <a
              href={`https://etherscan.io/nft/${inspected.contract}/${inspected.token}`}
              target="_blank"
              rel="noreferrer"
            >
              Verify on Etherscan ↗
            </a>
            <div className="stall-bottom">
              <div className="stall-price">
                <Coin />
                {fmt(inspected.price)} <span>$CHARM</span>
              </div>
              <button
                className="stall-buy"
                disabled={!available(inspected)}
                onClick={() => review(inspected)}
              >
                {action(inspected)}
              </button>
            </div>
          </>
        )}
      </dialog>
      {!data?.guest && (
        <>
          <h2 id="orders">My orders</h2>
          <p>Latest 100 purchases and attempts across Discord and UglyDex</p>
        </>
      )}
      {data && !data.guest && !data.orders.length && <p>No orders yet.</p>}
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
            <div className="stall-receipt">
              <div>
                {'contract' in selection.item ? (
                  <Portrait item={selection.item} />
                ) : (
                  <Examples />
                )}
              </div>
              <div>
                <small>LIVE PURCHASE</small>
                <h2>{selection.item.name}</h2>
                <div className="stall-price">
                  <Coin />
                  {fmt(selection.item.price)} <span>$CHARM</span>
                </div>
              </div>
            </div>
            {'contract' in selection.item ? (
              <code>{selection.item.contract}</code>
            ) : (
              <p>
                You’re commissioning one new custom Squig. Both pictured Squigs
                are examples. Discuss your design in your private Discord
                thread.
              </p>
            )}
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
                  !current(selection.item)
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
