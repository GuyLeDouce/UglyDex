'use client';
import { useEffect, useEffectEvent, useState, useRef } from 'react';
import Link from 'next/link';
import { formatGwei, getAddress, type Address } from 'viem';
import {
  FIRST_URI,
  folderMetadata,
  previewFirst,
  publishFirst,
  verifyMedia,
} from '@/domain/recognition-media';
import {
  FeePause,
  FIRST_CUTOFF,
  TIP,
  RECOGNITION_PATH,
  batches,
  feeInputs,
  feeQuote,
  parseFeeCap,
  parseFeeCaps,
  validateList,
  deliveryMask,
  countBits,
  type FeeCaps,
  type FeeInputs,
} from '@/domain/recognition';
import type { RecognitionSnapshot } from '@/domain/recognition-snapshot';
import { SQUIGS_CONTRACT } from '@/domain/validation';
import {
  confirmReceipt,
  connect,
  contractKey,
  deliverData,
  inspect,
  readBaseFee,
  readFeeCaps,
  readPending,
  registerData,
  saveFeeCaps,
  storage,
  submit,
  verifyBlock,
  type Pending,
  type Progress,
} from './wallet';
import css from './manager.module.css';

type Session = Awaited<ReturnType<typeof connect>>;
type Media = Awaited<ReturnType<typeof verifyMedia>>;
const formatTime = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString('en-CA', {
    timeZone: 'America/Toronto',
    dateStyle: 'medium',
    timeStyle: 'medium',
  });
const uriKey = storage + 'media-1:' + FIRST_URI;

function saveFile(filename: string, content: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([content], { type: 'application/octet-stream' }),
  );
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

function GasPanel({
  session,
  cap,
  phase,
  onReady,
}: {
  session: Session;
  cap: bigint;
  phase: string;
  onReady: () => void;
}) {
  const [base, setBase] = useState<bigint | null>();
  const [refresh, setRefresh] = useState(0);
  const notifyReady = useEffectEvent(onReady);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      if (document.hidden) return;
      let fee = null;
      try {
        if ((await session.client.getChainId()) === 1)
          fee = await readBaseFee(session.client);
      } catch {
        // Never leave a successful quote on screen after a failed read.
      }
      if (cancelled || document.hidden) return;
      setBase(fee);
      if (fee !== null && feeQuote(fee, cap).withinCap) notifyReady();
      timer = setTimeout(update, 15000);
    }
    function visibility() {
      clearTimeout(timer);
      setBase(undefined);
      if (!document.hidden) setRefresh((value) => value + 1);
    }
    void update();
    document.addEventListener('visibilitychange', visibility);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [session, refresh, cap]);
  const quote = base == null ? null : feeQuote(base, cap);
  return (
    <section className={css.gas} aria-label="Ethereum gas">
      <div>
        <strong className={quote?.withinCap ? css.good : css.error}>
          {base === undefined
            ? 'Checking gas…'
            : !quote
              ? 'Fee unavailable'
              : quote.withinCap
                ? 'Within cap'
                : 'Above cap'}
        </strong>
        <button
          type="button"
          onClick={() => {
            setBase(undefined);
            setRefresh((value) => value + 1);
          }}
        >
          Check gas
        </button>
      </div>
      {quote ? (
        <>
          <b>{quote.total} gwei</b>
          <p>
            Base {quote.base} + tip {quote.tip} gwei
          </p>
        </>
      ) : base === null ? (
        <p>Check your wallet’s Ethereum mainnet connection.</p>
      ) : null}
      <p>
        {phase} cap · {formatGwei(cap)} gwei
      </p>
      <p>Updates every 15 seconds. Retry manually when within cap.</p>
    </section>
  );
}

export default function Manager({
  access = 'admin',
}: {
  access?: 'admin' | 'wallet-session' | 'card-session';
}) {
  const [edition, setEdition] = useState('1');
  const [time, setTime] = useState('');
  const [address, setAddress] = useState<Address>();
  const [candidate, setCandidate] = useState('');
  const [session, setSession] = useState<Session>();
  const [pending, setPending] = useState<Pending | null>(null);
  const [lastTx, setLastTx] = useState<Pending | null>(null);
  const [chain, setChain] = useState<Progress>();
  const [snapshot, setSnapshot] = useState<RecognitionSnapshot>();
  const [media, setMedia] = useState<Media>();
  const [uri, setUri] = useState(FIRST_URI);
  const [files, setFiles] = useState<File[]>([]);
  const [folder, setFolder] = useState('');
  const [preview, setPreview] = useState('');
  const jwt = useRef<HTMLInputElement>(null);
  const [review, setReview] = useState(false);
  const [hold, setHold] = useState<Set<Address>>(new Set());
  const [busy, setBusy] = useState('');
  const [error, setError] = useState<string | FeePause>('');
  const [notice, setNotice] = useState('');
  const [gasRevision, setGasRevision] = useState(0);
  const [savedCaps, setSavedCaps] = useState<FeeCaps | null>(null);
  const [draft, setDraft] = useState<FeeInputs | null>(null);
  const inputs =
    draft ??
    (savedCaps ? feeInputs(savedCaps) : { deployment: '', airdrop: '' });
  const parsed = parseFeeCaps(inputs);
  // Editing either cap suspends new wallet requests until the change is saved or discarded.
  const caps = draft ? null : savedCaps;
  const airdropLabel = caps
    ? `Airdrop cap · ${formatGwei(caps.airdrop)} gwei`
    : 'Save your gas caps in Owner wallet to continue.';
  const stop = useRef(false);
  const active = useRef(false);
  const id = /^[1-9]\d{0,8}$/.test(edition) ? BigInt(edition) : 0n;
  const first = id === 1n;
  const cutoff = first ? FIRST_CUTOFF : Date.parse(time + 'Z') / 1000;
  const final = !!snapshot && snapshot.cutoff === cutoff && !!id;
  const parts = batches(snapshot?.recipients ?? []);
  const registered = !!chain?.cap;
  const matched =
    final &&
    registered &&
    chain?.uri === uri &&
    chain?.masks.length === parts.length;
  const ready = !!(session && address && final && chain && !pending && caps);
  const selected = parts.map((part, i) =>
    deliveryMask(part.list, chain?.masks[i] ?? 0n, hold),
  );
  const selectedCount = selected.reduce((sum, m) => sum + countBits(m), 0);
  const eligible = Number.isSafeInteger(cutoff) && cutoff > 0 && !!id;
  const saveTx = (p: Pending | null) => {
    setPending(p);
    if (p) setLastTx(p);
  };
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  useEffect(
    () => () => {
      stop.current = true;
    },
    [],
  );

  async function run(label: string, fn: () => Promise<void>) {
    if (active.current) return;
    active.current = true;
    setBusy(label);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (e) {
      if (e instanceof FeePause) setGasRevision((value) => value + 1);
      const message =
        e instanceof Error ? e.message : 'Unable to complete this step.';
      setError(
        e instanceof FeePause ? e : message.split('\n')[0].slice(0, 300),
      );
    } finally {
      active.current = false;
      setBusy('');
    }
  }

  function updateUri(value: string) {
    setUri(value);
    setMedia(undefined);
    setReview(false);
  }
  function resetEdition() {
    setSnapshot(undefined);
    setChain(undefined);
    setReview(false);
    setMedia(undefined);
    setHold(new Set());
    setError('');
    setNotice('');
  }
  async function attach(s: Session, value: string, snap = snapshot) {
    setChain(undefined);
    const target = getAddress(value.trim());
    const data = await inspect(s, target, id, snap);
    setChain(data);
    setAddress(target);
    setCandidate(target);
    setReview(false);
    localStorage.setItem(contractKey, target);
    if (data.uri && data.uri !== uri) updateUri(data.uri);
  }
  async function start(existing?: Session) {
    setSession(undefined);
    setAddress(undefined);
    setChain(undefined);
    setReview(false);
    const s = existing ?? (await connect());
    setSavedCaps(readFeeCaps());
    setSession(s);
    const current = readPending();
    saveTx(current);
    const known = localStorage.getItem(contractKey);
    if (first && !media && uri === FIRST_URI && localStorage.getItem(uriKey))
      updateUri(localStorage.getItem(uriKey)!);
    if (known) {
      setCandidate(known);
      await attach(s, known);
    }
  }
  async function saveCaps() {
    if (!parsed || pending) return;
    saveFeeCaps(parsed);
    setSavedCaps(parsed);
    setDraft(null);
    setNotice('Gas caps saved in this browser.');
  }
  // The wallet already approved the connection on the dedicated sign-in page.
  // Read existing permissions only. All wallet prompts require a click.
  const restoreWallet = useEffectEvent((s: Session) => {
    if (!session) void run('Checking connected wallet…', () => start(s));
  });
  useEffect(() => {
    if (access === 'admin' || !('ethereum' in window)) return;
    let cancelled = false;
    void connect(false)
      .then((s) => {
        if (!cancelled) restoreWallet(s);
      })
      .catch(() => {
        // The wallet may be locked or disconnected. Leave the connect button available.
      });
    return () => {
      cancelled = true;
    };
  }, [access]);
  async function signOut() {
    const res = await fetch('/api/recognition/session', {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'logout' }),
    });
    if (!res.ok) throw new Error('Could not sign out. Please retry.');
    window.location.replace(RECOGNITION_PATH);
  }
  async function deploy() {
    if (!session || !caps || address || pending || candidate.trim()) return;
    if (
      !window.confirm(
        `Deploy Squigs Recognition Cards on Ethereum with a maximum of ${formatGwei(caps.deployment)} gwei per gas including the tip? The connected wallet will own this contract. Check your history for an existing deployment first.`,
      )
    )
      return;
    const target = await submit(session, 'Deploy', saveTx, caps);
    if (target) await attach(session, target);
  }
  async function recover() {
    if (!session || !pending) return;
    const contract = await confirmReceipt(session, pending, saveTx);
    if (contract || address) await attach(session, (contract || address)!);
    setNotice('Confirmed on Ethereum.');
  }
  async function load(closing: number | null) {
    setReview(false);
    setSnapshot(undefined);
    setHold(new Set());
    setChain(undefined);
    const res = await fetch('/api/admin/recognition/snapshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cutoff: closing }),
      cache: 'no-store',
    });
    if (
      res.status === 404 ||
      !res.headers.get('content-type')?.includes('application/json')
    )
      throw new Error(
        'Your session may have expired. Reload the page to sign in again.',
      );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Could not read the snapshot.');
    validateList(data, closing);
    setSnapshot(data);
    if (session && address) await attach(session, address, data);
  }
  async function pin() {
    if (
      !first ||
      registered ||
      !window.confirm(
        'Publish both card faces, the interactive viewer and metadata to public IPFS using Pinata?',
      )
    )
      return;
    const token = jwt.current?.value ?? '';
    if (jwt.current) jwt.current.value = '';
    const result = await publishFirst(files, token);
    updateUri(result);
    localStorage.setItem(uriKey, result);
    setNotice(
      'Pinata returned a new metadata URI. Save it with your manifest. Verification can take a few minutes.',
    );
    setMedia(await verifyMedia(result, true));
  }
  async function verify() {
    setMedia(undefined);
    const data = await verifyMedia(uri, first);
    setMedia(data);
    if (first) localStorage.setItem(uriKey, uri);
  }
  function download(csv = false) {
    if (!snapshot) return;
    const stamp =
      'Squigs-' +
      edition +
      '-' +
      (final ? 'final' : 'preview') +
      '-' +
      snapshot.blockNumber;
    if (csv) {
      saveFile(
        stamp + '.csv',
        [
          'address,code_at_snapshot,batch,issued',
          ...snapshot.recipients.map((a, i) =>
            [
              a,
              snapshot.contracts.includes(a),
              Math.floor(i / 100) + 1,
              matched
                ? Boolean(
                    chain!.masks[Math.floor(i / 100)] & (1n << BigInt(i % 100)),
                  )
                : '',
            ].join(','),
          ),
        ].join('\n'),
      );
    } else {
      saveFile(
        stamp + '.json',
        JSON.stringify(
          {
            chainId: 1,
            collection: SQUIGS_CONTRACT,
            edition,
            contract: address,
            metadata: uri,
            final,
            ...snapshot,
            hashes: parts.map((p) => p.hash),
            deliveredMasks: matched
              ? chain!.masks.map((m) => '0x' + m.toString(16))
              : undefined,
          },
          null,
          2,
        ),
      );
    }
  }
  async function register() {
    if (
      !ready ||
      !caps ||
      !session ||
      !address ||
      !snapshot ||
      !review ||
      !media ||
      registered
    )
      return;
    const plan = { id, cutoff, snapshot, uri };
    await verifyBlock(session, plan);
    if ((await inspect(session, address, id, snapshot)).cap)
      throw new Error('Already registered. Refresh contract progress.');
    await verify();
    if (
      !window.confirm(
        'Permanently register card #' +
          edition +
          ' for ' +
          snapshot.recipients.length +
          ' wallets at block ' +
          snapshot.blockNumber +
          `? Airdrop cap is ${formatGwei(caps.airdrop)} gwei including the tip. The URI and recipient list cannot be edited.`,
      )
    )
      return;
    download();
    await submit(session, 'Register #' + edition, saveTx, caps, {
      to: address,
      data: registerData(plan, address),
    });
    await attach(session, address);
    setNotice('Edition registered. Review the batches below before sending.');
  }
  async function send(only?: number) {
    if (!session || !caps || !address || !ready || !matched || !snapshot)
      return;
    const plan = { id, cutoff, snapshot, uri };
    await verifyBlock(session, plan);
    stop.current = false;
    const pendingCount =
      only === undefined ? selectedCount : countBits(selected[only]);
    if (
      !pendingCount ||
      !window.confirm(
        'Request wallet approval for ' +
          pendingCount +
          ' deliveries of card #' +
          edition +
          `? Each batch uses a maximum of ${formatGwei(caps.airdrop)} gwei per gas including the tip and needs its own confirmation.`,
      )
    )
      return;
    let state = await inspect(session, address, id, snapshot);
    for (const [i, part] of parts.entries()) {
      if (stop.current) break;
      if (only !== undefined && only !== i) continue;
      const mask = deliveryMask(part.list, state.masks[i], hold);
      if (!mask) continue;
      if (state.uri !== uri)
        throw new Error('Metadata mismatch. Refresh progress.');
      const label =
        'Batch ' +
        (i + 1) +
        ' of ' +
        parts.length +
        ' · ' +
        countBits(mask) +
        ' wallets';
      setBusy(label);
      await submit(session, label, saveTx, caps, {
        to: address,
        data: deliverData(id, i, part, mask),
      });
      state = await inspect(session, address, id, snapshot);
      setChain(state);
      if ((state.masks[i] & mask) !== mask)
        throw new Error(
          'Receipt confirmed but progress is still updating. Recheck before resuming.',
        );
    }
    setNotice(
      state.issued === state.cap
        ? 'All wallets received a card. Save the delivery report.'
        : state.issued +
            ' delivered. ' +
            (state.cap - state.issued) +
            ' still reserved.',
    );
  }
  return (
    <div className={css.wrap}>
      <div className={css.nav}>
        {access === 'admin' ? (
          <Link href="/admin">← Collector support</Link>
        ) : (
          <Link href="/">← UglyDex</Link>
        )}
        <span>UGLY LABS &nbsp; / &nbsp; ETHEREUM</span>
        {access === 'card-session' && (
          <button
            disabled={!!busy}
            onClick={() => run('Signing out…', signOut)}
          >
            Sign out of cards
          </button>
        )}
      </div>
      <div className={css.hero}>
        <div>
          <div className={css.kicker}>
            Recognition cards &nbsp; / &nbsp; ERC-1155
          </div>
          <h1>{first ? 'Class of 2026' : 'Recognition card'}</h1>
          <p>One card per Squigs Reloaded wallet. Holders pay no mint fee.</p>
        </div>
        <div className={css.edition}>
          <label>
            Edition ID
            <input
              value={edition}
              inputMode="numeric"
              maxLength={9}
              disabled={!!busy || !!pending}
              onChange={(e) => {
                const v = e.target.value;
                resetEdition();
                setEdition(v);
                setUri(
                  v === '1' ? localStorage.getItem(uriKey) || FIRST_URI : '',
                );
              }}
            />
          </label>
          {!first && (
            <label>
              Exclusive cutoff · UTC
              <input
                type="datetime-local"
                value={time}
                disabled={!!busy}
                onChange={(e) => {
                  resetEdition();
                  setTime(e.target.value);
                }}
              />
            </label>
          )}
        </div>
      </div>
      <div className={css.banner} role="status" aria-live="polite">
        <span className={error ? css.error : ''}>
          {busy ||
            (error instanceof FeePause ? error.message : error) ||
            notice ||
            (pending
              ? 'Check the outstanding transaction before continuing.'
              : first
                ? 'Cutoff · End of Dec 31, 2026 in Toronto. Distribution · Jan 1, 2027.'
                : 'Enter an edition number and cutoff, then refresh contract progress.')}
        </span>
        {lastTx && (
          <a
            target="_blank"
            rel="noreferrer"
            href={'https://etherscan.io/tx/' + lastTx.hash}
          >
            {lastTx.label} ↗
          </a>
        )}
        {busy.startsWith('Batch') && (
          <button
            onClick={() => {
              stop.current = true;
              setNotice('Stopped after the current batch.');
            }}
          >
            Stop after batch
          </button>
        )}
      </div>
      <fieldset disabled={!!busy} className={css.grid}>
        <section className={css.box}>
          <h2>
            <b>01</b> Owner wallet
          </h2>
          <p>
            Only 0x1929…5808 can sign here. Use Ethereum mainnet in your wallet
            browser. No seed phrase or token approvals.
          </p>
          <div className={css.actions}>
            <button
              className={css.main}
              onClick={() => run('Checking wallet…', start)}
            >
              {session ? 'Reconnect' : 'Connect owner wallet'}
            </button>
            {pending && (
              <button onClick={() => run('Checking confirmation…', recover)}>
                Check receipt
              </button>
            )}
          </div>
          {session && (
            <>
              <small>Connected wallet</small>
              <code>{session.account}</code>
              {savedCaps && (
                <GasPanel
                  key={gasRevision}
                  session={session}
                  phase={address ? 'Airdrop' : 'Deployment'}
                  cap={address ? savedCaps.airdrop : savedCaps.deployment}
                  onReady={() =>
                    setError((previous) =>
                      previous instanceof FeePause ? '' : previous,
                    )
                  }
                />
              )}
              <section id="gas-caps" className={css.caps} aria-label="Gas caps">
                <h3>Max gwei</h3>
                <p>
                  Deployment covers the contract. Airdrop covers registration
                  and every batch. Both include the {formatGwei(TIP)} gwei tip.
                </p>
                <div className={css.capFields}>
                  {(['deployment', 'airdrop'] as const).map((key) => {
                    const title =
                      key === 'deployment' ? 'Deployment' : 'Airdrop';
                    return (
                      <label key={key}>
                        {title}
                        <input
                          aria-label={title + ' max gwei'}
                          aria-invalid={parseFeeCap(inputs[key]) === null}
                          aria-describedby="cap-guidance"
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          disabled={!!pending}
                          value={inputs[key]}
                          onChange={(e) => {
                            const next = { ...inputs, [key]: e.target.value };
                            const saved = savedCaps && feeInputs(savedCaps);
                            setDraft(
                              saved?.deployment === next.deployment &&
                                saved.airdrop === next.airdrop
                                ? null
                                : next,
                            );
                            setNotice('');
                          }}
                        />
                      </label>
                    );
                  })}
                </div>
                <p
                  id="cap-guidance"
                  className={parsed ? undefined : css.error}
                  aria-live="polite"
                >
                  {!parsed
                    ? `Enter both caps above ${formatGwei(TIP)} gwei. Use up to 9 decimal places.`
                    : draft
                      ? 'Unsaved changes. Save or cancel before signing.'
                      : 'Saved settings apply only in this browser.'}
                </p>
                <div className={css.actions}>
                  <button
                    type="button"
                    className={css.main}
                    disabled={!draft || !parsed || !!pending}
                    onClick={() => run('Saving caps…', saveCaps)}
                  >
                    Save caps
                  </button>
                  {draft && savedCaps && (
                    <button
                      type="button"
                      disabled={!!pending}
                      onClick={() => setDraft(null)}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </section>
              {address ? (
                <>
                  <small>Recognition contract</small>
                  <a
                    href={'https://etherscan.io/address/' + address}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {address} ↗
                  </a>
                  <div className={css.actions}>
                    <button
                      disabled={!id}
                      onClick={() =>
                        run('Reading Ethereum…', () => attach(session, address))
                      }
                    >
                      Refresh progress
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <label>
                    Existing recognition contract
                    <input
                      placeholder="0x… to resume a deployment"
                      value={candidate}
                      onChange={(e) => setCandidate(e.target.value)}
                    />
                  </label>
                  <div className={css.actions}>
                    <button
                      disabled={!candidate || !id || !!pending}
                      onClick={() =>
                        run('Checking bytecode and owner…', () =>
                          attach(session, candidate),
                        )
                      }
                    >
                      Use existing
                    </button>
                    <button
                      disabled={!!candidate.trim() || !!pending || !caps}
                      onClick={() => run('Deploying contract…', deploy)}
                    >
                      Deploy new contract
                    </button>
                  </div>
                </>
              )}
            </>
          )}
          <p>
            Each request sends 0 ETH plus gas. Check the final fees in your
            wallet.
          </p>
        </section>
        <section className={css.box}>
          <h2>
            <b>02</b> Card artwork
          </h2>
          {first && uri === FIRST_URI && !media && (
            <p>
              The Class of 2026 metadata is already linked. Select Verify media
              to check both faces and try the rotating card.
            </p>
          )}
          {first && !registered && (
            <details>
              <summary>Build metadata for another Pinata folder</summary>
              <p>
                Upload the mint kit’s <strong>media</strong> folder to public
                IPFS in{' '}
                <a
                  href="https://app.pinata.cloud/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Pinata ↗
                </a>
                . Paste its folder CID here to build matching metadata.
              </p>
              <label>
                Public media folder CID
                <input
                  value={folder}
                  onChange={(e) => setFolder(e.target.value)}
                  placeholder="bafy… or Qm…"
                />
              </label>
              <button
                disabled={!folder}
                onClick={() =>
                  run('Preparing metadata…', async () =>
                    saveFile('metadata.json', folderMetadata(folder)),
                  )
                }
              >
                Save metadata.json
              </button>
              <p>
                Upload that JSON file separately to Pinata. Use the file’s CID
                in the token metadata field below, then verify the media. No API
                key is needed.
              </p>
            </details>
          )}
          {first && (
            <details>
              <summary>Local preview or direct upload with an API key</summary>
              <p>
                Select front.png, back.png and index.html from the mint kit’s
                media folder. The viewer includes both sides and slow rotation.
              </p>
              <input
                aria-label="Select card files"
                type="file"
                multiple
                accept=".html,.png"
                onChange={(e) => {
                  const list = Array.from(e.target.files || []);
                  setFiles(list);
                  setPreview('');
                  const view = list.find((f) => f.name === 'index.html');
                  if (view)
                    void run('Checking artwork…', async () =>
                      setPreview(await previewFirst(view)),
                    );
                }}
              />
              {preview && (
                <iframe
                  sandbox="allow-scripts"
                  title="Class of 2026 preview"
                  src={preview}
                />
              )}
              {!registered && (
                <>
                  <label>
                    Temporary Pinata upload JWT
                    <input
                      ref={jwt}
                      type="password"
                      autoComplete="off"
                      placeholder="Upload-only access for four files"
                    />
                  </label>
                  <p>
                    The browser sends this key directly to Pinata. Revoke it
                    after upload. If the kit is already pinned, skip this step.
                  </p>
                  <button
                    disabled={files.length < 3}
                    onClick={() => run('Publishing to Pinata…', pin)}
                  >
                    Publish four files
                  </button>
                </>
              )}
            </details>
          )}
          <label>
            Token metadata URI
            <input
              value={uri}
              readOnly={registered}
              onChange={(e) => {
                const v = e.target.value.trim();
                updateUri(/^(Qm|baf)/.test(v) ? 'ipfs://' + v : v);
              }}
              placeholder="ipfs://…"
            />
          </label>
          <div className={css.actions}>
            <button
              onClick={() =>
                run('Checking metadata, cover and viewer…', verify)
              }
              disabled={!uri}
            >
              Verify media
            </button>
            {media && !media.verifiedHtml && (
              <a target="_blank" rel="noreferrer" href={media.viewer}>
                View card ↗
              </a>
            )}
          </div>
          {media && <p className={css.good}>Verified · {media.name}</p>}
          {media?.verifiedHtml && (
            <iframe
              sandbox="allow-scripts"
              title="Verified Class of 2026 card"
              srcDoc={media.verifiedHtml}
            />
          )}
        </section>
        <section className={css.box}>
          <h2>
            <b>03</b> Holder snapshot
          </h2>
          <p>
            {first
              ? 'UglyDex saves the last block before midnight Toronto time once finalized.'
              : 'The last finalized Ethereum block before the chosen time determines eligibility.'}{' '}
            We check all 4,444 IDs and exclude only zero and dead addresses.
          </p>
          <div className={css.actions}>
            <button
              onClick={() =>
                run('Reading all Squigs owners…', () => load(null))
              }
            >
              Preview holders
            </button>
            <button
              className={css.main}
              disabled={!eligible}
              onClick={() =>
                run('Reading finalized snapshot…', () => load(cutoff))
              }
            >
              Load final snapshot
            </button>
          </div>
          {snapshot && (
            <>
              <div className={css.stats}>
                <div>
                  <strong>{snapshot.recipients.length}</strong>Wallets
                </div>
                <div>
                  <strong>{snapshot.contracts.length}</strong>With code
                </div>
                <div>
                  <strong>{parts.length}</strong>Batches
                </div>
              </div>
              <p>
                {final ? 'Final snapshot' : 'Preview only'} ·{' '}
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={'https://etherscan.io/block/' + snapshot.blockNumber}
                >
                  Block {snapshot.blockNumber} ↗
                </a>
                <br />
                {formatTime(snapshot.timestamp)} ET · {snapshot.excluded}{' '}
                excluded tokens
              </p>
              <code>{snapshot.blockHash}</code>
              <div className={css.actions}>
                <button onClick={() => download()}>Save manifest</button>
                <button onClick={() => download(true)}>Save CSV</button>
              </div>
            </>
          )}
        </section>
        <section className={css.box}>
          <h2>
            <b>04</b> Register edition
          </h2>
          {session && !registered && (
            <p>
              <a href="#gas-caps">{airdropLabel} ↑</a>
            </p>
          )}
          {registered ? (
            <>
              <p className={css.good}>
                Registered · #{edition} · {chain?.cap} copies
              </p>
              <p>
                {matched
                  ? 'Every batch matches the final snapshot.'
                  : 'Load the matching final snapshot to reconcile deliveries.'}
              </p>
            </>
          ) : (
            <>
              <p>
                This permanently locks the metadata and ordered wallet list.
                There is no public mint. Keep the manifest and your IPFS pins.
              </p>
              <ul>
                {[
                  [address && chain, 'Owner and contract verified'],
                  [media, 'Public media verified'],
                  [final, 'Final snapshot loaded'],
                ].map(([done, label]) => (
                  <li className={done ? css.good : ''} key={String(label)}>
                    {done ? '✓' : '○'} {String(label)}
                  </li>
                ))}
              </ul>
              <label className={css.check}>
                <input
                  type="checkbox"
                  checked={review}
                  disabled={!ready || !media}
                  onChange={(e) => setReview(e.target.checked)}
                />
                I reviewed the artwork, wallet list and cutoff.
              </label>
              <button
                className={css.main}
                disabled={!ready || !media || !review}
                onClick={() => run('Checking registration…', register)}
              >
                Register card #{edition}
              </button>
            </>
          )}
        </section>
        <section className={css.box + ' ' + css.wide}>
          <h2>
            <b>05</b> Distribute cards
          </h2>
          {session && (
            <p>
              <a href="#gas-caps">{airdropLabel} ↑</a>
            </p>
          )}
          <p>
            Every batch needs your signature. A failed batch rolls back. To
            isolate a receiver, expand its batch and hold the wallet for a later
            retry. Its copy stays reserved. Holds clear on reload.
          </p>
          {registered && chain && (
            <>
              <strong>
                {chain.issued} / {chain.cap} delivered
              </strong>
              <progress value={chain.issued} max={chain.cap} />
            </>
          )}
          {matched && chain && snapshot && (
            <>
              <div className={css.actions}>
                <button
                  className={css.main}
                  disabled={!ready || !selectedCount}
                  onClick={() => run('Preparing delivery…', () => send())}
                >
                  Send remaining · {selectedCount}
                </button>
                <button onClick={() => download(true)}>Delivery report</button>
                {hold.size > 0 && (
                  <button onClick={() => setHold(new Set())}>
                    Clear holds · {hold.size}
                  </button>
                )}
              </div>
              {parts.map((part, i) => (
                <div className={css.batch} key={part.hash}>
                  <details>
                    <summary>
                      Batch {i + 1} · {countBits(chain.masks[i])} /{' '}
                      {part.list.length} delivered
                    </summary>
                    <div className={css.list}>
                      {part.list.map((a, j) => {
                        const sent =
                          (chain.masks[i] & (1n << BigInt(j))) !== 0n;
                        return (
                          <label className={css.check} key={a}>
                            <input
                              type="checkbox"
                              disabled={sent}
                              checked={!sent && hold.has(a)}
                              onChange={(e) => {
                                const next = new Set(hold);
                                if (e.target.checked) next.add(a);
                                else next.delete(a);
                                setHold(next);
                              }}
                            />
                            {sent ? 'Sent' : 'Hold'} {a}
                            {snapshot.contracts.includes(a) ? ' · code' : ''}
                          </label>
                        );
                      })}
                    </div>
                  </details>
                  <button
                    disabled={!ready || !selected[i]}
                    onClick={() => run('Preparing delivery…', () => send(i))}
                  >
                    Send {countBits(selected[i])}
                  </button>
                </div>
              ))}
            </>
          )}
        </section>
      </fieldset>
    </div>
  );
}
