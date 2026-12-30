'use client';
import { formatEther } from 'viem';
import {
  costs,
  methods,
  type Activity,
  type Overview,
  type Profile,
} from '@/domain/agent';
import { type Scan } from '@/domain/mission';
import s from './wallet.module.css';

export function Insignia({ patch }: { patch: Profile['patch'] }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 64"
      width="56"
      height="56"
      className={s.pin}
    >
      <path
        d="M32 3 58 16v24L32 61 6 40V16Z"
        fill={
          patch === 'Bolt'
            ? '#ffe24e'
            : patch === 'Orbit'
              ? '#d7aeff'
              : '#63ffe1'
        }
        stroke="#100f21"
        strokeWidth="5"
      />
      <g stroke="#18152c" strokeWidth="4" fill="none" strokeLinecap="round">
        {patch === 'Bolt' ? (
          <path fill="#19162b" d="M38 15 20 34h10l-3 14 17-21H34Z" />
        ) : patch === 'Orbit' ? (
          <g transform="rotate(-30 32 32)">
            <circle cx="32" cy="32" r="12" />
            <ellipse cx="32" cy="32" rx="22" ry="6" />
          </g>
        ) : (
          <>
            <circle cx="32" cy="31" r="14" />
            <path d="M32 11v7m0 26v6M12 31h7m26 0h7M32 31l9-9" />
            <circle cx="32" cy="31" r="2" />
          </>
        )}
      </g>
    </svg>
  );
}
export function MissionBoard({
  state,
  queue,
  launch,
  history,
  now,
}: {
  state: Overview;
  queue: Activity[];
  launch: () => void;
  history: () => void;
  now: number;
}) {
  const recent = state.activity.filter((j) => !queue.includes(j));
  const wins = recent.filter((j) => j.status === 'minted');
  const timed = recent.filter((j) => j.releasedAt);
  const avg =
    timed.reduce(
      (n, j) => n + Date.parse(j.releasedAt!) - j.plan.starts * 1000,
      0,
    ) / timed.length;
  const held = queue.reduce((n, j) => n + costs(j.plan).total, 0n);
  const last = wins[0];
  return (
    <>
      <div className={s.numbers}>
        <div>
          <small>In queue</small>
          <strong>{queue.length} / 5</strong>
        </div>
        <div title="Maximum cost of queued orders. Funds stay in the wallet.">
          <small>Reserved · ETH</small>
          <strong>{formatEther(held)}</strong>
        </div>
        <div>
          <small>NFTs minted</small>
          <strong>{wins.reduce((n, j) => n + j.plan.quantity, 0)}</strong>
        </div>
        <div>
          <small>Avg. release</small>
          <strong>{timed.length ? Math.round(avg) + ' ms' : '—'}</strong>
        </div>
      </div>
      <p className={s.legend}>
        Mint and release stats cover the last {recent.length} closed orders.
        Reserved ETH is a spending estimate, not a wallet lock.
      </p>
      <section className={s.operation}>
        <small>01　/　MISSION BOARD</small>
        <h2>{queue.length ? 'Upcoming drops' : 'Standing by'}</h2>
        {!queue.length && (
          <p>
            {state.profile.enabled
              ? 'Give me a contract. I’ll check the drop before you sign.'
              : 'Enable scheduled mints in Agent when you’re ready. You can scout a contract now.'}
          </p>
        )}
        {queue.map((j, i) => {
          const seconds = Math.max(0, j.plan.starts - Math.floor(now / 1000));
          return (
            <div key={j.id} className={s.order}>
              <small>
                0{i + 1}　/　{j.status.toUpperCase()}
              </small>
              <h3>{methods[j.plan.method ?? 'field']}</h3>
              <strong>
                {seconds
                  ? Math.floor(seconds / 3600) +
                    'h ' +
                    Math.floor((seconds % 3600) / 60) +
                    'm ' +
                    (seconds % 60) +
                    's'
                  : j.note}
              </strong>
              <p>
                {new Date(j.plan.starts * 1000).toLocaleString()} ·{' '}
                {j.plan.quantity} NFT · up to {formatEther(costs(j.plan).total)}{' '}
                ETH
              </p>
              <a
                href={'https://sepolia.etherscan.io/address/' + j.plan.contract}
                target="_blank"
                rel="noreferrer"
              >
                {j.plan.contract.slice(0, 8)}…{j.plan.contract.slice(-6)} ↗
              </a>
            </div>
          );
        })}
        <button onClick={launch}>+ New mission</button>{' '}
        <button className={s.secondary} onClick={history}>
          Mission log →
        </button>
      </section>
      {last && (
        <article className={s.order}>
          <small>LAST SUCCESS　/　SEPOLIA</small>
          <h3>
            {last.plan.quantity} NFT{last.plan.quantity > 1 ? 's' : ''} secured
          </h3>
          <p>
            {last.note} · {last.attempts} submission
            {last.attempts === 1 ? '' : 's'}
          </p>
          <a
            href={'https://sepolia.etherscan.io/tx/' + last.txHash}
            target="_blank"
            rel="noreferrer"
          >
            View receipt ↗
          </a>
        </article>
      )}
    </>
  );
}
export function Brief({ scan }: { scan: Scan }) {
  return (
    <article className={s.order}>
      <small>DROP REPORT　/　{scan.source}</small>
      <h3>{scan.name}</h3>
      <a
        href={'https://sepolia.etherscan.io/address/' + scan.contract + '#code'}
        target="_blank"
        rel="noreferrer"
      >
        Inspect contract ↗
      </a>
      <p>{scan.methods.map((k) => methods[k]).join(' · ')}</p>
      <p>
        Reported price{' '}
        {scan.price === undefined ? 'unknown' : scan.price + ' ETH'}
        　·　Remaining {scan.remaining ?? 'unknown'}　·　Wallet limit{' '}
        {scan.limit ?? 'unknown'}
      </p>
      <p>
        Opens{' '}
        {scan.opens ? new Date(scan.opens * 1000).toLocaleString() : 'unknown'}
        　·　Closes{' '}
        {scan.closes
          ? new Date(scan.closes * 1000).toLocaleString()
          : 'unknown'}
      </p>
      <p>
        Base fee {scan.fee} gwei{' '}
        {scan.creator ? ' · Creator wallet matched' : ''}{' '}
        {scan.proof ? ' · Wallet proof verified' : ''}
      </p>
      {scan.warnings.map((w) => (
        <p className={s.warning} key={w}>
          {w}
        </p>
      ))}
      <small>
        Only mint calls are allowed. These checks cannot guarantee a safe
        contract.
      </small>
    </article>
  );
}
