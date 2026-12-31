'use client';
import { phaseSevenSummary } from '@/domain/competition';
import { RaceLab } from './race-lab';
import { formatEther } from 'viem';
import {
  costs,
  methods,
  type Activity,
  type Overview,
  type Profile,
} from '@/domain/agent';
import { risk, type Scan } from '@/domain/mission';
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
  const r = state.record,
    trial = state.trial,
    b = state.benchmark;
  const phase = phaseSevenSummary(state.activity);
  const settled = r ? r.wins + r.failed : 0;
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
          <strong>
            {r?.minted ?? wins.reduce((n, j) => n + j.plan.quantity, 0)}
          </strong>
        </div>
        <div>
          <small>Avg. release</small>
          <strong>
            {r?.average != null
              ? r.average + ' ms'
              : timed.length
                ? Math.round(avg) + ' ms'
                : '—'}
          </strong>
        </div>
      </div>
      <p className={s.legend}>
        {r
          ? 'Lifetime figures for this Sepolia wallet.'
          : 'Recent completed orders.'}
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
              <p>
                {j.strategy ?? 'Manual'} · {j.watch ?? 'Monitoring'}{' '}
                {j.checkpoint &&
                  ' · Next check ' + new Date(j.checkpoint).toLocaleString()}
              </p>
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
      {trial && (
        <section className={s.operation}>
          <small>PHASE 8.1　/　SEPOLIA</small>
          <h2>Ugly Rush · Safety · {trial.count} / 20</h2>
          <p>
            Last 20 closed Phase 8.1 Benchmark orders, excluding cancellations.{' '}
            {trial.prevented} stopped before submission, including{' '}
            {trial.dependent} dependent orders.
            {trial.notified != null && (
              <>
                {' '}
                Armed and minted Discord receipts for {trial.notified} of{' '}
                {trial.count} orders.
              </>
            )}
          </p>
          <div className={s.numbers}>
            <div>
              <small>Minted</small>
              <strong>
                {trial.confirmed} / {trial.count}
              </strong>
            </div>
            <div>
              <small>Preflight passed</small>
              <strong>
                {trial.preflight} / {trial.count}
              </strong>
            </div>
          </div>
          <h2>First send · {trial.samples} / 20</h2>
          <p>
            Only timed sends in this group. Unsent orders never count as zero
            milliseconds.
          </p>
          <div className={s.numbers}>
            <div>
              <small>Median · target &lt;30 ms</small>
              <strong>
                {trial.median == null ? '—' : trial.median + ' ms'}
              </strong>
            </div>
            <div>
              <small>P95 · target &lt;75 ms</small>
              <strong>{trial.p95 == null ? '—' : trial.p95 + ' ms'}</strong>
            </div>
          </div>
          <p>
            Mean {trial.mean == null ? '—' : trial.mean + ' ms'} ·{' '}
            {trial.outliers} at or above 75 ms
          </p>
          <p>
            Mean block inclusion{' '}
            {trial.inclusion == null ? '—' : trial.inclusion.toFixed(1) + ' s'}{' '}
            · {trial.measured} measured
          </p>
          <p>
            {trial.tokens} NFTs minted · {trial.fallbacks} smaller orders
            submitted · {trial.retries} orders retried
          </p>
          <button onClick={history}>Inspect mission timings →</button>
        </section>
      )}
      {b && (
        <section className={s.operation}>
          <small>ALL VERSIONS　/　SEPOLIA</small>
          <h2>Benchmark · {b.count} / 50</h2>
          <p>
            Latest 50 closed Benchmark orders, excluding cancellations. Each
            order needs its own signature. Queue up to five at a time.
          </p>
          <div className={s.numbers}>
            <div>
              <small>Minted</small>
              <strong>
                {b.confirmed} / {b.count}
              </strong>
            </div>
            <div>
              <small>First send under 50 ms</small>
              <strong>
                {b.under50} / {b.samples}
              </strong>
            </div>
            <div>
              <small>Median · target &lt;30 ms</small>
              <strong>{b.median == null ? '—' : b.median + ' ms'}</strong>
            </div>
            <div>
              <small>P95 · target &lt;75 ms</small>
              <strong>{b.p95 == null ? '—' : b.p95 + ' ms'}</strong>
            </div>
          </div>
          <p>
            {b.replacements} replacement attempts · Provider timings and Discord
            receipts appear in the mission log.
          </p>
        </section>
      )}
      {r && (
        <section className={s.operation}>
          <small>02　/　FLIGHT RECORD · SEPOLIA</small>
          <h2>
            {settled
              ? Math.round((100 * r.wins) / settled) + '% success'
              : 'No settled missions'}
          </h2>
          <div className={s.numbers}>
            <div>
              <small>Successful</small>
              <strong>{r.wins}</strong>
            </div>
            <div>
              <small>Failed</small>
              <strong>{r.failed}</strong>
            </div>
            <div>
              <small>Fastest release</small>
              <strong>{r.fastest === null ? '—' : r.fastest + ' ms'}</strong>
            </div>
            <div>
              <small>Recorded gas · ETH</small>
              <strong>{r.gas}</strong>
            </div>
          </div>
          <div className={s.numbers}>
            <div>
              <small>Median release</small>
              <strong>{r.median == null ? '—' : r.median + ' ms'}</strong>
            </div>
            <div>
              <small>95th percentile</small>
              <strong>{r.p95 == null ? '—' : r.p95 + ' ms'}</strong>
            </div>
            <div>
              <small>Mean receipt detection</small>
              <strong>
                {r.confirmation == null
                  ? '—'
                  : (r.confirmation / 1000).toFixed(1) + ' s'}
              </strong>
            </div>
            <div>
              <small>Gas paid / gas budget</small>
              <strong>{r.gasPercent == null ? '—' : r.gasPercent + '%'}</strong>
            </div>
          </div>
          <p>
            {r.samples} timed releases · Targets below 100 ms median and 250 ms
            at P95. Phase 6.1 measures first send. Earlier releases used the
            database claim time. Receipt detection includes polling. Gas uses
            recorded fees and signed limits.
          </p>
          <h3>Phase 7 · First send</h3>
          <p>
            Phase 7 orders in the latest 50 closed missions · {phase.samples}{' '}
            timed. Receipt detection includes polling.
          </p>
          <div className={s.numbers}>
            <div>
              <small>Minted / closed excl. cancellations</small>
              <strong>
                {phase.confirmed} / {phase.count}
              </strong>
            </div>
            <div>
              <small>Median</small>
              <strong>
                {phase.median === null ? '—' : phase.median + ' ms'}
              </strong>
            </div>
            <div>
              <small>P95</small>
              <strong>{phase.p95 === null ? '—' : phase.p95 + ' ms'}</strong>
            </div>
            <div>
              <small>Replacement attempts</small>
              <strong>{phase.replacements}</strong>
            </div>
          </div>
          <RaceLab
            median={phase.median ?? r.median}
            tail={phase.p95 ?? r.p95}
          />
          <p>
            Excludes {r.cancelled} cancellations and unresolved orders from
            success rate.{' '}
            {r.missing > 0 && r.missing + ' submissions without recorded gas.'}
          </p>
          <p>
            {r.wins > 0 ? '★ First catch' : '☆ First catch'}　
            {r.minted >= 5 ? '★ Five secured' : '☆ Five secured'}　
            {r.fastest !== null && r.fastest < 250
              ? '★ Under 250 ms'
              : '☆ Under 250 ms'}
          </p>
          {r.reasons.length > 0 && (
            <details>
              <summary>Failures and items to review</summary>
              {r.reasons.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </details>
          )}
        </section>
      )}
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
      <strong className={risk(scan) === 'Low risk' ? undefined : s.warning}>
        {risk(scan)} · {scan.platform}
      </strong>
      <p>
        {scan.methods.includes('public') ? 'Public method detected · ' : ''}
        {scan.root ? 'Allowlist · ' : ''}
        {scan.guaranteed ? 'Contract reports guaranteed access · ' : ''}
        {scan.eligible === false
          ? 'Not listed'
          : scan.eligible || scan.proof || scan.creator
            ? 'Wallet check passed'
            : 'Eligibility unknown'}
      </p>
      {scan.mintedByWallet !== undefined && (
        <p>Minted by wallet {scan.mintedByWallet}</p>
      )}
      {scan.root && (
        <p>
          WL price {scan.wlPrice ?? 'unreported'} · Opens{' '}
          {scan.wlStart
            ? new Date(scan.wlStart * 1000).toLocaleString()
            : 'unknown'}{' '}
          · Closes{' '}
          {scan.wlEnd
            ? new Date(scan.wlEnd * 1000).toLocaleString()
            : 'unknown'}
        </p>
      )}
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
      {scan.outlook ? (
        <p className={scan.outlook.volatile ? s.warning : undefined}>
          Gas outlook · {scan.outlook.blocks} blocks · peak {scan.outlook.peak}{' '}
          gwei ·{' '}
          {scan.outlook.volatile ? 'High volatility. ' : 'Normal range. '}
          {scan.outlook.overLimit
            ? 'Above protocol limit. Wait for lower fees.'
            : 'Suggested ceiling ' +
              scan.outlook.ceiling +
              ' gwei. Review the actual quote before signing.'}
        </p>
      ) : (
        <p>Gas history unavailable · check the live quote.</p>
      )}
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
