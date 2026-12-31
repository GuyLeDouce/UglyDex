'use client';
import { reserveSigned } from '@/domain/agent72';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  usePrivy,
  useSignTransaction,
  type ConnectedWallet,
} from '@privy-io/react-auth';
import { usePathname } from 'next/navigation';
import { recommend, type Market } from '@/domain/competition';
import { advice } from '@/domain/beast';
import { Insignia, MissionBoard, Brief } from './missions';
import {
  stressFees,
  modes,
  type Mode,
  risk,
  parseDrop,
  type Scan,
} from '@/domain/mission';
import {
  formatGwei,
  parseGwei,
  formatEther,
  getAddress,
  keccak256,
  type Hex,
} from 'viem';
import { squigArtwork } from '@/domain/assets';
import { Artwork } from '@/components/artwork';
import {
  asDraft,
  alternative,
  patches,
  planFields,
  costs,
  methods,
  external,
  isProof,
  queueSize,
  draftFields,
  liveStates,
  exactMint,
  checkCost,
  expires,
  type Draft,
  type Profile,
  type Overview,
  type Activity,
} from '@/domain/agent';
import { outcome } from '@/domain/agent8';
import fixture from '../../../../contracts/agent/benchmark.json';
import artifact from '../../../../contracts/agent/drop.json';
import { connect } from './connection';
import { checkBudget } from './sepolia-check';
import s from './wallet.module.css';

const explorer = 'https://sepolia.etherscan.io/';
const fixtureProof = ('0x' + '1'.padStart(64, '0')) as Hex;
const blank = (): Omit<Draft, 'contract'> & { contract: string } => ({
  contract: '',
  quantity: 1,
  price: '0.0001',
  minutes: 10,
  fee: '0.1',
  budget: '0.002',
  retries: 2,
  starts: Math.ceil(Date.now() / 60000) * 60 + 600,
});
const localTime = (seconds: number) =>
  new Date(
    seconds * 1000 - new Date(seconds * 1000).getTimezoneOffset() * 60000,
  )
    .toISOString()
    .slice(0, 16);
const when = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
const short = (v: string) => v.slice(0, 7) + '…' + v.slice(-5);
const defaultProfile = {
  name: 'Agent Ugly',
  token: null,
  enabled: false,
  ceiling: '0.005',
};
const tabs = ['Missions', 'Wallet', 'Schedule', 'Agent', 'Activity'] as const;
type Tab = (typeof tabs)[number];
export function Agent({
  wallet,
  children,
  balance,
  refresh,
  manualBusy,
  blockSend,
}: {
  wallet: ConnectedWallet;
  children: ReactNode;
  balance: string;
  refresh: () => void;
  manualBusy: boolean;
  blockSend: (v: boolean) => void;
}) {
  const address = getAddress(wallet.address);
  const { getAccessToken } = usePrivy();
  const { signTransaction } = useSignTransaction();
  const path = usePathname();
  const [scan, report] = useState<Scan>();
  const [adaptive, auto] = useState(true);
  const [mode, setMode] = useState<Mode>('Watcher');
  const [sim, simulation] = useState<{ key: string; note: string }>();
  const [tab, show] = useState<Tab>(
    path === '/admin/agent' ? 'Missions' : 'Wallet',
  );
  const [state, setState] = useState<Overview>();
  const [profile, edit] = useState<Profile>(defaultProfile);
  const [form, fill] = useState(blank);
  const [notice, tell] = useState('');
  const [busy, wait] = useState(false);
  const [deployHash, setDeploy] = useState('');
  const [query, search] = useState('');
  const epoch = useRef(0);
  useEffect(
    () => () => {
      epoch.current++;
    },
    [address],
  );
  const loaded = useRef(false),
    running = useRef(false);
  const [now, clock] = useState(() => Date.now());
  const last = useRef('');
  const queue =
    state?.activity.filter((j) => liveStates.includes(j.status)) ?? [];
  const live = queue[0];
  const tail = queue.at(-1);
  const [proofText, setProof] = useState<string>();
  const externalMint = external(form);
  const current = state?.profile;
  const disabled = busy || manualBusy;
  const api = useCallback(
    async (action: string, extra: object = {}) => {
      const token = await getAccessToken();
      if (!token) throw Error('Unlock Privy to manage your agent.');
      const res = await fetch('/api/admin/agent', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ address, action, ...extra }),
        cache: 'no-store',
        redirect: 'error',
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error || 'Check your admin session.');
      return data;
    },
    [getAccessToken, address],
  );
  const load = useCallback(async () => {
    const data: Overview = await api('read');
    setState(data);
    if (!loaded.current) {
      edit({
        ...data.profile,
        token: data.profile.token ?? data.tokens[0] ?? null,
      });
      if (data.draft) fill(data.draft);
      else if (localStorage.getItem('agent-drop:' + address))
        fill((v) => ({
          ...v,
          contract: localStorage.getItem('agent-drop:' + address) || '',
        }));
      loaded.current = true;
    }
  }, [address, api]);
  const isLive = !!live;
  useEffect(() => {
    const check = () => {
      if (!running.current)
        void load().catch(() => tell('Agent offline. Refresh to reconnect.'));
    };
    const first = setTimeout(check, 0);
    const poll = setInterval(check, isLive ? 6500 : 45000);
    return () => {
      clearTimeout(first);
      clearInterval(poll);
    };
  }, [load, isLive]);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => clock(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live]);
  useEffect(() => {
    blockSend(Boolean(live) || busy);
    const id = state?.activity.find((j) => j.status === 'minted')?.txHash;
    if (id && last.current !== id) {
      last.current = id;
      refresh();
    }
  }, [state, live, busy, refresh, blockSend]);
  async function run(task: () => Promise<string>) {
    if (running.current) return;
    running.current = true;
    wait(true);
    tell('Checking…');
    try {
      tell(await task());
      await load();
    } catch (e) {
      simulation(undefined);
      tell(
        e instanceof Error && e.constructor === Error && e.message.length < 200
          ? e.message
          : 'Action unconfirmed. Check Activity and wallet history before retrying.',
      );
    } finally {
      running.current = false;
      wait(false);
    }
  }
  async function deploy(test = false) {
    const data = (test ? fixture : artifact).data as Hex;
    const { reader, writer } = await connect(wallet);
    if (
      keccak256(data) !==
      (test
        ? '0xe9c88ad5f712d604e65e69caca0e6a3547a0682441ca67a3bc632f21b3a5b108'
        : '0xf5764c34e696fbdb4d01e2eada3b995479f2ed089c9356609e69f56c989f457f')
    )
      throw Error('Unexpected deployment.');
    const overview: Overview = await api('read');
    if (overview.activity.some((j) => liveStates.includes(j.status)))
      throw Error('Wait for the queue to clear.');
    const gas = await reader.estimateGas({ account: address, data });
    const fees = await reader.estimateFeesPerGas();
    const { limit, maximum } = checkBudget(
      gas,
      fees.maxFeePerGas,
      await reader.getBalance({ address }),
    );
    if (
      !window.confirm(
        [
          test
            ? 'Deploy Ugly Agent Benchmark on Ethereum Sepolia?'
            : 'Deploy Ugly Agent Field Test on Ethereum Sepolia?',
          'Only ' + address + ' can mint.',
          test
            ? '64 free NFTs · standard and Merkle mint paths · no expiry'
            : '24 NFTs · opens in 60 seconds · closes after 30 days.',
          'Value: 0 ETH. No allowances.',
          'Maximum gas: ' + formatEther(maximum) + ' Sepolia ETH',
          'No scheduled mint will be signed.',
        ].join('\n'),
      )
    )
      return 'Deployment cancelled.';
    const hash = await writer.sendTransaction({
      account: address,
      data,
      gas: limit,
      ...fees,
    });
    setDeploy(hash);
    tell('Deploying on Sepolia…');
    const receipt = await reader.waitForTransactionReceipt({
      hash,
      timeout: 120000,
    });
    if (!receipt.contractAddress || receipt.status !== 'success')
      throw Error('Deployment failed. Check history.');
    if (test) {
      const runtime = await reader.getCode({
        address: receipt.contractAddress,
      });
      if (!runtime || keccak256(runtime) !== keccak256(fixture.runtime as Hex))
        throw Error('Unexpected runtime. Check deployment before scheduling.');
    }
    localStorage.setItem('agent-drop:' + address, receipt.contractAddress);
    const next = {
      ...blank(),
      contract: receipt.contractAddress,
      ...(test
        ? { method: 'allowlist' as const, proof: [fixtureProof], price: '0' }
        : {}),
    };
    setDeploy('');
    setProof(undefined);
    fill(next);
    refresh();
    await api('draft', { draft: next });
    return 'Test drop ready. Set the start time and sign a separate mint order.';
  }
  function readForm(): Draft {
    const p = draftFields.safeParse(form);
    if (!p.success)
      throw Error(
        'Check the contract, price, proof (up to 32 bytes32 hashes), start, quantity, window, gas and budget.',
      );
    return p.data;
  }
  async function discover() {
    let contract;
    try {
      contract = parseDrop(form.contract);
    } catch {
      throw Error(
        'Paste a Sepolia address or Sepolia Etherscan contract link.',
      );
    }
    const result: Scan = await api('scan', { contract });
    report(result);
    setProof(undefined);
    const method = result.proof
      ? (result.methods.find(isProof) ?? result.methods[0])
      : result.methods[0];
    const starts = Math.max(
      blank().starts,
      tail ? expires(tail.plan) : 0,
      (isProof(method) ? result.wlStart : undefined) ?? result.opens ?? 0,
    );
    fill({
      ...form,
      contract,
      method,
      ...(method === 'field'
        ? { fallbackQuantity: undefined, supplyBuffer: undefined }
        : {}),
      starts: Math.ceil(starts / 60) * 60,
      proof: isProof(method) ? (result.proof ?? []) : undefined,
      price:
        (isProof(method) ? result.wlPrice : undefined) ?? result.price ?? '',
    });
    return 'Scan complete. Check the suggested terms before signing.';
  }
  async function arm(onlyTest = false) {
    const generation = epoch.current;
    simulation(undefined);
    const draft = readForm();
    if (adaptive && mode === 'Ugly Rush' && draft.maxBump) draft.maxBump = 0;
    checkCost(draft, current!.ceiling);
    const strategy = adaptive && !draft.priority ? mode : undefined;
    const fresh: Scan = await api('scan', { contract: draft.contract });
    report(fresh);
    if (scan?.contract === draft.contract && fresh.codeHash !== scan.codeHash)
      throw Error('Contract changed. Review the new scan.');
    const preview = await api('preview', {
      draft,
      adaptive: adaptive && !draft.priority,
      strategy,
    });
    const { remaining, baseNonce, gas, block, shifted } = preview;
    const plan = planFields.parse(preview.plan);
    const { nonce, codeHash } = plan;
    if (
      JSON.stringify(asDraft(plan)) !==
        JSON.stringify({ ...draft, fee: plan.fee }) ||
      plan.gasCeiling !== draft.fee ||
      parseGwei(plan.fee) > parseGwei(draft.fee) ||
      ((!adaptive || !!draft.priority || strategy === 'Ugly Rush') &&
        plan.fee !== draft.fee)
    )
      throw Error('Order changed during simulation.');
    if (
      fresh.contract === draft.contract &&
      codeHash &&
      fresh.codeHash !== codeHash
    )
      throw Error('Bytecode changed. Scan again.');
    checkCost(plan, current!.ceiling);
    const { reader } = await connect(wallet);
    const latest = await reader.getBlock();
    if (latest.baseFeePerGas == null)
      throw Error('Cannot verify current gas. Try again.');
    const required =
      latest.baseFeePerGas + exactMint(plan, address).maxPriorityFeePerGas;
    if (required > parseGwei(plan.fee))
      throw Error(
        'Gas moved above the quote. Base plus tip now needs ' +
          formatGwei(required) +
          ' gwei. Review your ceiling and simulate again.',
      );
    const note =
      (adaptive && !draft.priority
        ? (preview.market
            ? marketText(preview.market)
            : 'Fee history unavailable · using node estimate or default') +
          ' · '
        : '') +
      (plan.tip === '0.001' ? 'Priority limit reached · ' : '') +
      'Live base fee ' +
      formatGwei(latest.baseFeePerGas) +
      ' gwei · ceiling ' +
      draft.fee +
      ' gwei · ' +
      (strategy === 'Ugly Rush'
        ? 'Signing will authorize the full ceiling. Actual fee depends on inclusion. '
        : adaptive &&
            !draft.priority &&
            plan.fee === draft.fee &&
            mode !== 'Full Send'
          ? 'Warning — quote reached your ceiling. '
          : '') +
      (preview.projected
        ? 'Projected start time · gas limit only'
        : shifted
          ? 'Test rehearsal using current block time'
          : 'Simulation passed') +
      ' · block ' +
      block +
      ' · ' +
      gas +
      ' gas · fee cap ' +
      plan.fee +
      ' gwei · tip ' +
      formatGwei(exactMint(plan, address).maxPriorityFeePerGas) +
      ' gwei · max ' +
      formatEther(costs(plan).total) +
      ' ETH' +
      (strategy === 'Ugly Rush'
        ? ' · Base fee stress test ' +
          stressFees(
            latest.baseFeePerGas,
            exactMint(plan, address).maxPriorityFeePerGas,
            parseGwei(plan.fee),
          )
            .map(
              ({ factor, fits }) =>
                factor + '× ' + (fits ? 'fits' : 'above cap'),
            )
            .join(' · ')
        : '');
    simulation({
      key: JSON.stringify([form, adaptive, mode]),
      note:
        note +
        (plan.fallbackQuantity
          ? ' · Fallback ×' +
            plan.fallbackQuantity +
            ' also simulated. Two signatures required.'
          : ''),
    });
    if (onlyTest) return 'Simulation complete. No signature requested.';
    const smaller = alternative(plan);
    const tx = exactMint(plan, address);
    if (
      (await reader.getTransactionCount({ address, blockTag: 'pending' })) !==
      baseNonce
    )
      throw Error('Wallet is busy. Refresh and try again.');
    if (codeHash) {
      const code = await reader.getCode({ address: draft.contract });
      if (!code || keccak256(code) !== codeHash)
        throw Error('Contract changed. Refresh the order.');
    }
    if (
      !window.confirm(
        [
          smaller
            ? 'Authorize two mutually exclusive Sepolia transactions with the same nonce?'
            : 'Authorize one offline Sepolia mint?',
          ...(smaller
            ? [
                'Fallback ×' +
                  smaller.quantity +
                  ' requires a second signature. Only one transaction can settle.',
              ]
            : []),
          'Extra supply required: ' + (plan.supplyBuffer ?? 0),
          (strategy ?? 'Manual') + ' · ' + risk(fresh),
          ...fresh.warnings,
          note,
          'Contract: ' + tx.to,
          'To your wallet: ' + address,
          methods[plan.method ?? 'field'],
          'Quantity: ' +
            plan.quantity +
            (remaining === null
              ? ' · external supply unknown'
              : ' of ' + remaining + ' remaining'),
          ...(codeHash
            ? [
                'External contract. Verify the address and price. The signature has no on-chain expiry. Gas can be lost on reverts.',
              ]
            : []),
          when(plan.starts) + ' – ' + when(expires(plan)),
          'Price: ' +
            formatEther(tx.value) +
            ' ETH · gas cap ' +
            plan.fee +
            ' gwei',
          'Maximum total: ' + formatEther(costs(plan).total) + ' test ETH',
          plan.maxBump
            ? 'Separate approval required · up to +' +
              plan.maxBump +
              '% within ' +
              draft.fee +
              ' gwei and ' +
              plan.budget +
              ' test ETH'
            : 'Speed-up disabled',
          'Priority fee up to ' +
            (plan.tip ??
              (tx.maxPriorityFeePerGas === tx.maxFeePerGas
                ? plan.fee
                : '0.0001')) +
            ' gwei',
          'Nonce ' +
            nonce +
            ' · up to ' +
            plan.retries +
            ' retries of this exact transaction.',
          'UglyDex stores the signed transaction until submission or cancellation. Stop cannot recall a submission.',
        ].join('\n'),
      )
    )
      return 'Nothing signed.';
    tell('Review the one-time transaction in Privy.');
    const { signature } = await signTransaction(
      {
        to: tx.to,
        data: tx.data,
        gasLimit: tx.gas,
        value: tx.value,
        chainId: 11155111,
        type: 2,
        maxFeePerGas: tx.maxFeePerGas,
        maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
        nonce,
      },
      { address, uiOptions: { showWalletUIs: true } },
    );
    let fallbackRaw: string | undefined;
    if (smaller) {
      if (generation !== epoch.current) throw Error('Wallet changed.');
      const other = exactMint(smaller, address);
      if (
        !window.confirm(
          [
            'Authorize the smaller alternative for ' + other.to + '?',
            'Quantity ' +
              smaller.quantity +
              ' · nonce ' +
              other.nonce +
              ' · Sepolia',
            'Price ' +
              formatEther(other.value) +
              ' ETH · maximum with gas ' +
              formatEther(costs(smaller).total) +
              ' ETH',
            'Same window, wallet and fee limits. Declining leaves both orders unarmed.',
          ].join('\n'),
        )
      )
        return 'Neither option armed.';
      fallbackRaw = (
        await signTransaction(
          {
            to: other.to,
            data: other.data,
            gasLimit: other.gas,
            value: other.value,
            chainId: 11155111,
            type: 2,
            maxFeePerGas: other.maxFeePerGas,
            maxPriorityFeePerGas: other.maxPriorityFeePerGas,
            nonce: other.nonce,
          },
          { address, uiOptions: { showWalletUIs: true } },
        )
      ).signature;
    }
    await reserveSigned(
      () =>
        api('arm', {
          draftCeiling: draft.fee,
          plan,
          raw: signature,
          fallbackRaw,
          strategy,
        }),
      plan.starts,
      () => epoch.current === generation,
      () =>
        tell(
          'Previous mint settling. Keep this tab open. Retrying the same signed order for up to 90 seconds.',
        ),
    );
    show('Activity');
    return 'Armed. You can close UglyDex. Avoid sending from this wallet until the order settles.';
  }
  function recover(j: Activity) {
    const rush = j.strategy === 'Ugly Rush';
    auto(j.strategy !== 'Manual');
    setMode(modes.find((m) => m === j.strategy) ?? 'Watcher');
    const draft = asDraft(j.plan, j.plan.gasCeiling ?? j.plan.fee);
    fill({
      ...draft,
      starts: Math.max(blank().starts, tail ? expires(tail.plan) + 60 : 0),
      maxBump: rush ? 0 : draft.maxBump,
    });
    report(undefined);
    simulation(undefined);
    setProof(undefined);
    tell(
      'Unsigned recovery draft. Check the new window and price, then simulate. The next nonce is recalculated from Sepolia and your queue. Sign each order separately.',
    );
    show('Schedule');
  }
  async function stop() {
    epoch.current++;
    await api('stop');
    edit((v) => ({ ...v, enabled: false }));
    await load();
    tell(
      'Agent off. Unsent jobs cancelled. Submitted transactions can still settle.',
    );
  }
  async function cancel(j: Activity) {
    await api('cancel', { id: j.id });
    setProof(undefined);
    fill(asDraft(j.plan, j.strategy === 'Manual' ? j.plan.fee : form.fee));
    show('Schedule');
    return 'Cancelled and removed from the queue. Review changes and sign again to reschedule.';
  }
  function marketText(m: Market) {
    return (
      'Phase 8.1 · ' +
      m.providers.join(' + ') +
      ' · ' +
      m.fill +
      '% block usage · recent P75 tip ' +
      m.tip +
      ' gwei'
    );
  }
  async function speedUp(j: Activity) {
    const { market } = await api('market');
    if (!market)
      throw Error(
        'No fresh Sepolia quote. Keep watching the original transaction.',
      );
    const { tier, plan } = recommend(j.plan, market, current!.ceiling);
    const raised = planFields.parse(plan);
    const { reader } = await connect(wallet);
    const [original, block] = await Promise.all([
      reader.getTransaction({ hash: j.txHash as Hex }),
      reader.getBlock(),
    ]);
    if (
      original.blockNumber !== null ||
      now >= expires(raised) * 1000 ||
      Number(block.timestamp) >= expires(raised) ||
      block.baseFeePerGas == null ||
      block.baseFeePerGas + parseGwei(plan.tip) > parseGwei(plan.fee)
    )
      throw Error('Order or network changed. Refresh activity.');
    checkCost(raised, current!.ceiling);
    const tx = exactMint(raised, address);
    if (
      !window.confirm(
        [
          'Replace one pending Sepolia mint?',
          'Same contract ' + tx.to + ' · nonce ' + tx.nonce,
          methods[raised.method ?? 'field'] + ' × ' + raised.quantity,
          'To ' + address + ' · ' + formatEther(tx.value) + ' test ETH',
          marketText(market),
          tier +
            '% increase rounded up · ' +
            plan.fee +
            ' gwei cap · ' +
            plan.tip +
            ' gwei tip. New maximum ' +
            formatEther(costs(raised).total) +
            ' test ETH including gas.',
          'Either version may settle. External signatures do not expire on chain.',
        ].join('\n'),
      )
    )
      return 'No change.';
    const { signature } = await signTransaction(
      {
        to: tx.to,
        data: tx.data,
        gasLimit: tx.gas,
        value: tx.value,
        chainId: 11155111,
        type: 2,
        maxFeePerGas: tx.maxFeePerGas,
        maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
        nonce: tx.nonce,
      },
      { address, uiOptions: { showWalletUIs: true } },
    );
    const result = await api('replace', { id: j.id, raw: signature, tier });
    return result.ok
      ? 'Replacement submitted. Watching both hashes.'
      : 'Submission uncertain. Watching both hashes.';
  }
  async function invalidate(j: Activity) {
    const { reader, writer } = await connect(wallet);
    const nonce = await reader.getTransactionCount({
      address,
      blockTag: 'pending',
    });
    if (nonce !== j.plan.nonce)
      throw Error('This nonce is already spent or pending.');
    const fees = await reader.estimateFeesPerGas();
    const { limit, maximum } = checkBudget(
      await reader.estimateGas({ account: address, to: address, value: 0n }),
      fees.maxFeePerGas,
      await reader.getBalance({ address }),
    );
    if (
      !window.confirm(
        'Invalidate every signed transaction using nonce ' +
          nonce +
          '? Send 0 Sepolia ETH to yourself. Maximum gas ' +
          formatEther(maximum) +
          ' ETH.',
      )
    )
      return 'No change.';
    const hash = await writer.sendTransaction({
      account: address,
      to: address,
      nonce,
      value: 0n,
      gas: limit,
      ...fees,
    });
    const r = await reader.waitForTransactionReceipt({ hash });
    refresh();
    return r.status === 'success'
      ? 'Nonce spent. Previous signature cannot execute.'
      : 'Check wallet history.';
  }
  const p = draftFields.safeParse(form);
  const tokens = state?.tokens.filter((id) => String(id).includes(query)) ?? [];
  const avatar =
    profile.token && state?.tokens.includes(profile.token)
      ? profile.token
      : state?.tokens[0];
  const remaining = live
    ? Math.max(0, Math.ceil(live.plan.starts - now / 1000))
    : 0;
  const switchTo = (v: Tab) => {
    show(v);
    tell('');
  };
  return (
    <>
      <div className={s.hero} data-patch={profile.patch || 'Radar'}>
        <div className={s.heroCopy}>
          <small>
            SEPOLIA　/　{(profile.patch || 'Radar').toUpperCase()}　·　
            {avatar ? '#' + avatar : 'UNASSIGNED'}
          </small>
          <h2>{profile.name || 'Agent Ugly'}</h2>
          <strong className={s.funds} title={balance}>
            {balance.endsWith(' ETH')
              ? Number(balance.split(' ')[0]).toFixed(6) + ' test ETH'
              : balance}
          </strong>
          <button
            className={s.address}
            onClick={() =>
              navigator.clipboard.writeText(address).then(
                () => tell('Wallet address copied.'),
                () => tell(address),
              )
            }
          >
            {short(address)}　⧉
          </button>
          <p>
            {live
              ? live.status === 'armed'
                ? remaining
                  ? 'Mint in ' + remaining + 's'
                  : 'Checking for an eligible block…'
                : 'Checking Sepolia receipt…'
              : current?.enabled
                ? 'On duty · no scheduled mint'
                : state
                  ? 'Off duty · manual signing'
                  : 'Checking agent…'}
          </p>
        </div>
        <button
          className={s.portrait}
          onClick={() => switchTo('Agent')}
          aria-label="Choose agent Squig"
        >
          {avatar ? (
            <Artwork
              src={squigArtwork(avatar)}
              alt={'Squig #' + avatar}
              sizes="200px"
            />
          ) : (
            <b>?</b>
          )}
          <Insignia patch={profile.patch} />
          <span>{avatar ? 'SQUIG #' + avatar : 'PICK AVATAR'}</span>
        </button>
      </div>
      <div className={s.bar}>
        {tabs.map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => switchTo(t)}>
            {t}
          </button>
        ))}
      </div>
      {current?.enabled || live ? (
        <div className={s.alert}>
          <span>
            {live
              ? queue.length +
                ' / ' +
                queueSize +
                ' · ' +
                live.status.toUpperCase() +
                ' · ' +
                when(live.plan.starts)
              : 'Agent enabled'}{' '}
            · Locking Privy won’t stop a job.
          </span>
          <button
            className={s.stop}
            onClick={() =>
              stop().catch(() =>
                tell('Stop not confirmed. Check Activity immediately.'),
              )
            }
          >
            Emergency stop
          </button>
        </div>
      ) : null}
      {notice && (
        <div className={s.notice} role="status">
          {notice}
        </div>
      )}
      <div hidden={tab !== 'Wallet'}>{children}</div>
      {tab !== 'Wallet' && !state && (
        <section>
          <h2>Connecting to your agent</h2>
          <button
            onClick={() =>
              run(async () => {
                await load();
                return 'Connected.';
              })
            }
          >
            Retry
          </button>
        </section>
      )}
      {tab === 'Missions' && state && (
        <MissionBoard
          now={now}
          state={state}
          queue={queue}
          launch={() => switchTo('Schedule')}
          history={() => switchTo('Activity')}
        />
      )}
      {tab === 'Agent' && state && (
        <section>
          <small>01　/　PERSONALIZE</small>
          <h2>Agent ID</h2>
          <div className={s.patches}>
            {patches.map((k) => (
              <button
                key={k}
                aria-pressed={(profile.patch ?? 'Radar') === k}
                onClick={() => edit({ ...profile, patch: k })}
              >
                <Insignia patch={k} />
                {k}
              </button>
            ))}
          </div>
          <div className={s.grid}>
            <label>
              Agent name
              <input
                value={profile.name}
                maxLength={28}
                onChange={(e) => edit({ ...profile, name: e.target.value })}
              />
            </label>
            <label>
              Maximum per mint, including gas · ETH
              <input
                disabled={!!live}
                inputMode="decimal"
                value={profile.ceiling}
                onChange={(e) => edit({ ...profile, ceiling: e.target.value })}
              />
            </label>
          </div>
          <label>
            Pick an owned Squig · {state.tokens.length} available
            <input
              type="search"
              value={query}
              placeholder="Find by token number"
              onChange={(e) => search(e.target.value.replace(/\D/g, ''))}
            />
          </label>
          <div className={s.picker}>
            {tokens.map((t) => (
              <button
                key={t}
                aria-pressed={avatar === t}
                onClick={() => edit({ ...profile, token: t })}
              >
                <Artwork
                  src={squigArtwork(t)}
                  alt={'Squig #' + t}
                  sizes="88px"
                />
                #{t}
              </button>
            ))}
          </div>
          {!tokens.length && (
            <p>No matching Squigs on this collector profile.</p>
          )}
          <label className={s.toggle}>
            <input
              type="checkbox"
              checked={profile.enabled}
              onChange={(e) => edit({ ...profile, enabled: e.target.checked })}
            />{' '}
            Enable scheduled mints
          </label>
          <p>
            Hard limit 0.02 test ETH per order. Every mint needs a separate
            signature. Switching off cancels unsent jobs.
          </p>
          <button
            disabled={disabled}
            onClick={() =>
              run(async () => {
                await api('save', { profile });
                return 'Agent settings saved.';
              })
            }
          >
            Save agent
          </button>
          <button className={s.secondary} onClick={() => switchTo('Schedule')}>
            Open schedule →
          </button>
          <article>
            <small>DISCORD　/　PRIVATE ALERTS</small>
            <p>
              {state.alerts?.enabled
                ? 'Ugly Bot alerts enabled · private channel 1587711178325491762'
                : state.alerts?.available
                  ? 'Send a connection test and mission updates to private Discord channel 1587711178325491762 using Ugly Bot.'
                  : 'Offline · Requires Discord owner sign-in and a configured bot.'}
            </p>
            {state.alerts?.last && <p>{state.alerts.last}</p>}
            {(state.alerts?.available || state.alerts?.enabled) && (
              <button
                className={s.secondary}
                disabled={disabled}
                onClick={() =>
                  run(async () => {
                    await api('alerts', { enabled: !state.alerts?.enabled });
                    return 'Alert settings updated.';
                  })
                }
              >
                {state.alerts?.enabled
                  ? 'Turn off alerts'
                  : 'Enable channel alerts and send test'}
              </button>
            )}
          </article>
        </section>
      )}
      {tab === 'Schedule' && state && (
        <section>
          <small>02　/　SEPOLIA ONLY</small>
          <h2>Plan a mission</h2>
          <label>
            Drop contract
            <input
              value={form.contract}
              placeholder="0x… or Sepolia Etherscan link"
              onChange={(e) => {
                report(undefined);
                setProof(undefined);
                fill({
                  ...form,
                  contract: e.target.value.trim(),
                  fallbackQuantity: undefined,
                  supplyBuffer: undefined,
                  proof: undefined,
                });
              }}
            />
          </label>
          <button
            disabled={disabled || !form.contract}
            onClick={() => run(discover)}
          >
            Scan drop →
          </button>
          {scan && scan.contract === form.contract && <Brief scan={scan} />}
          <div className={s.cost}>
            <small>
              QUEUE · {queue.length} / {queueSize}
            </small>
            {queue.map((j) => (
              <p key={j.id}>
                #{j.plan.nonce} · {when(j.plan.starts)} ·{' '}
                {short(j.plan.contract)} · {j.plan.quantity} NFT
              </p>
            ))}
            {tail ? (
              <button
                className={s.secondary}
                onClick={() =>
                  fill({
                    ...form,
                    starts: Math.max(expires(tail.plan), blank().starts),
                  })
                }
              >
                Use next available window
              </button>
            ) : (
              <p>No pending orders. Each mint needs its own signature.</p>
            )}
          </div>
          <label>
            Mint method
            <select
              value={form.method ?? 'field'}
              onChange={(e) => {
                const method = e.target.value as Draft['method'];
                setProof(undefined);
                fill({
                  ...form,
                  method,
                  fallbackQuantity: undefined,
                  supplyBuffer: undefined,
                  price:
                    scan?.contract === form.contract
                      ? ((isProof(method) ? scan.wlPrice : undefined) ??
                        scan.price ??
                        '')
                      : method === 'field'
                        ? '0.0001'
                        : externalMint
                          ? form.price
                          : '0',
                  proof: isProof(method)
                    ? (form.proof ??
                      (scan?.contract === form.contract
                        ? scan.proof
                        : undefined) ??
                      [])
                    : undefined,
                });
              }}
            >
              {Object.entries(methods).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {externalMint ? (
            <p>
              Direct Sepolia ERC-721 contracts only. Check the contract and
              exact price with the project. External payments may be permanent.
              The scheduler stops at the deadline, but an external signature has
              no built-in expiry.
            </p>
          ) : (
            <p>The Field Test returns the mint payment. Gas is spent.</p>
          )}
          {isProof(form.method) && (
            <label>
              Wallet proof · JSON array or comma-separated hashes
              <textarea
                rows={4}
                placeholder='["0x…", "0x…"]'
                value={proofText ?? JSON.stringify(form.proof ?? [])}
                onChange={(e) => {
                  const v = e.target.value;
                  setProof(v);
                  let proof: Hex[] | undefined;
                  try {
                    const data = v.trim().startsWith('[')
                      ? JSON.parse(v)
                      : v.trim().split(/[\s,]+/);
                    if (Array.isArray(data)) proof = data;
                  } catch {}
                  fill({ ...form, proof });
                }}
              />
              {form.proof && form.proof.length > 0 && (
                <small>{form.proof.length} proof hashes entered · </small>
              )}
              <small>
                Sorted Merkle tree · address leaves · merkleRoot(). Use [] only
                for a single leaf.
              </small>
            </label>
          )}
          <details open={!form.contract}>
            <summary>Set up a test drop</summary>
            <p>
              One deployment, 24 originals, 1–3 per order. Opens 60 seconds
              after deployment and lasts 30 days.
            </p>
            <button
              disabled={disabled || !!live || !!deployHash}
              onClick={() => run(deploy)}
            >
              Review test deployment
            </button>
            <p>
              Benchmark · 64 free standard and allowlist mints for the deploying
              wallet. The test proof loads automatically.
            </p>
            <button
              disabled={disabled || !!live || !!deployHash}
              onClick={() => run(() => deploy(true))}
            >
              Review Benchmark deployment
            </button>
            {deployHash && (
              <a
                href={explorer + 'tx/' + deployHash}
                target="_blank"
                rel="noreferrer"
              >
                View deployment ↗
              </a>
            )}
          </details>
          <div className={s.grid}>
            <label>
              Start · {Intl.DateTimeFormat().resolvedOptions().timeZone}
              <input
                type="datetime-local"
                value={form.starts ? localTime(form.starts) : ''}
                onChange={(e) =>
                  fill({
                    ...form,
                    starts: Date.parse(e.target.value) / 1000 || 0,
                  })
                }
              />
            </label>
            <label>
              Mint window · minutes
              <input
                type="number"
                min="1"
                max="60"
                value={form.minutes || ''}
                onChange={(e) =>
                  fill({ ...form, minutes: Number(e.target.value) })
                }
              />
            </label>
            <label>
              Price per NFT · ETH
              <input
                readOnly={!externalMint}
                inputMode="decimal"
                value={form.price}
                onChange={(e) => fill({ ...form, price: e.target.value })}
              />
            </label>
            <label>
              Quantity
              <input
                type="number"
                min="1"
                max="3"
                value={form.quantity || ''}
                onChange={(e) =>
                  fill({
                    ...form,
                    quantity: Number(e.target.value),
                    fallbackQuantity: undefined,
                  })
                }
              />
            </label>
            <label>
              Gas ceiling · gwei
              <input
                inputMode="decimal"
                value={form.fee}
                onChange={(e) => fill({ ...form, fee: e.target.value })}
              />
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() => fill({ ...form, fee: blank().fee })}
            >
              Use default ceiling ({blank().fee} gwei)
            </button>
            {p.success && (
              <p>
                Maximum at your ceiling including mint price ·{' '}
                {formatEther(costs(p.data).total)} Sepolia ETH. Older drafts may
                contain a previous quote. Review before signing.
              </p>
            )}
            <label>
              Order budget · ETH
              <input
                inputMode="decimal"
                value={form.budget}
                onChange={(e) => fill({ ...form, budget: e.target.value })}
              />
            </label>
            <label>
              Maximum speed-up
              <select
                disabled={
                  !!form.priority ||
                  !!form.fallbackQuantity ||
                  (adaptive && mode === 'Ugly Rush')
                }
                value={
                  adaptive && mode === 'Ugly Rush' ? 0 : (form.maxBump ?? 0)
                }
                onChange={(e) =>
                  fill({
                    ...form,
                    maxBump: Number(e.target.value) as Draft['maxBump'],
                  })
                }
              >
                <option value={0}>Off</option>
                {[25, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    Up to +{n}% · sign separately
                  </option>
                ))}
              </select>
            </label>
            <label>
              Retries after uncertain submission
              <select
                value={form.retries}
                onChange={(e) =>
                  fill({ ...form, retries: Number(e.target.value) })
                }
              >
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <option key={i}>{i}</option>
                ))}
              </select>
            </label>
            <div className={s.cost}>
              <small>WORST-CASE TOTAL</small>
              <strong>
                {p.success
                  ? formatEther(costs(p.data).total) + ' ETH'
                  : 'Check inputs'}
              </strong>
              1,500,000 gas limit
            </div>
          </div>
          <p>
            Queue up to five orders in chronological order with separate
            windows. Maximum combined cost 0.02 test ETH. External calls must
            pass simulation at dispatch. An unused earlier nonce blocks later
            orders. Cancel from the end or stop all.
          </p>
          <h3>Phase 8.1 · Race controls</h3>
          {form.method && form.method !== 'field' && (
            <>
              <label>
                Smaller quantity if supply or wallet allowance drops
                <select
                  value={form.fallbackQuantity ?? ''}
                  onChange={(e) =>
                    fill({
                      ...form,
                      maxBump: 0,
                      fallbackQuantity: e.target.value
                        ? (Number(e.target.value) as 1 | 2)
                        : undefined,
                    })
                  }
                >
                  <option value="">Exact quantity only</option>
                  {form.quantity > 1 && <option value="1">1 NFT</option>}
                  {form.quantity > 2 && <option value="2">2 NFTs</option>}
                </select>
              </label>
              <label>
                Extra NFTs required in supply
                <select
                  value={form.supplyBuffer ?? 0}
                  onChange={(e) =>
                    fill({
                      ...form,
                      supplyBuffer: Number(e.target.value) || undefined,
                    })
                  }
                >
                  {[0, 1, 2, 3, 5, 10].map((n) => (
                    <option key={n} value={n}>
                      {n || 'Off'}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                Each fallback needs a separate signature with the same nonce.
                Only one can settle. A buffer skips thin supply and can block
                later orders. Supply may change after submission and a revert
                can cost gas.
              </p>
            </>
          )}
          <label>
            Priority fee · gwei
            <select
              value={form.priority ?? ''}
              onChange={(e) =>
                fill({
                  ...form,
                  maxBump: 0,
                  priority: (e.target.value || undefined) as Draft['priority'],
                })
              }
            >
              <option value="">Use strategy</option>
              {['0.00025', '0.0005', '0.001'].map((v) => (
                <option key={v} value={v}>
                  {v} fixed
                </option>
              ))}
            </select>
          </label>
          {form.priority && (
            <p>
              Fixed priority overrides the strategy and uses the full gas
              ceiling. Speed-ups are off.
            </p>
          )}
          <label className={s.toggle}>
            <input
              type="checkbox"
              disabled={!!form.priority}
              checked={adaptive && !form.priority}
              onChange={(e) => auto(e.target.checked)}
            />{' '}
            Adaptive gas
          </label>
          {adaptive && !form.priority && (
            <label>
              Execution strategy
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as Mode)}
              >
                {modes.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
          )}
          <p>
            {form.priority
              ? 'Fixed priority fee.'
              : adaptive
                ? {
                    'Cheap & Ugly':
                      'Current base fee plus half the suggested tip. May miss a busy drop.',
                    Watcher: 'Twice the base fee plus the network tip.',
                    'Ugly Rush':
                      'Signs the full gas ceiling with a doubled adaptive tip. You pay for gas used at the effective price. No additional speed-up.',
                    'Full Send':
                      'Uses your entire gas price cap with up to 0.001 gwei priority.',
                  }[mode] +
                  ' All quotes respect your cap and the 0.001 gwei tip limit.'
                : 'Manual fee ceiling.'}{' '}
            Fees lock at signature. Adaptive quotes use the last eight blocks
            when available. A pending mint with room below its cap can receive
            one separately signed increase of 25%, 50% or 100% within your
            original ceiling and budget.
          </p>
          <button
            disabled={disabled}
            className={s.secondary}
            onClick={() => run(() => arm(true))}
          >
            Simulate mint
          </button>
          {sim?.key === JSON.stringify([form, adaptive, mode]) && (
            <p role="status">{sim.note}</p>
          )}
          {!current?.enabled && (
            <p>Enable your agent in the Agent tab to arm a mint.</p>
          )}
          <button
            disabled={disabled}
            className={s.secondary}
            onClick={() =>
              run(async () => {
                await api('draft', { draft: readForm() });
                return 'Draft saved. This does not change a signed order.';
              })
            }
          >
            Save draft
          </button>
          <button
            disabled={
              disabled ||
              queue.length >= queueSize ||
              queue.some((j) => j.status !== 'armed') ||
              !current?.enabled
            }
            onClick={() => run(() => arm())}
          >
            Review &amp; sign mint
          </button>
        </section>
      )}
      {tab === 'Activity' && state && (
        <section>
          <small>03　/　QUEUE + LAST 15 ORDERS</small>
          <h2>Mint activity</h2>
          {!state.activity.length && (
            <p>
              No signed orders yet. Scheduled mints and receipts will appear
              here.
            </p>
          )}
          {state.activity.map((j) => (
            <article key={j.id}>
              <small>
                {j.status.toUpperCase()}　/　{j.plan.quantity} NFT ·{' '}
                {j.attempts} submissions
              </small>
              <h3>
                {when(j.plan.starts)} – {when(expires(j.plan))}
              </h3>
              <p>
                {methods[j.plan.method ?? 'field']} · {j.note}
              </p>
              {outcome(j) && <strong>{outcome(j)}</strong>}
              {j.plan.fallbackQuantity && j.status === 'armed' && (
                <p>Signed fallback ×{j.plan.fallbackQuantity}</p>
              )}
              {!!j.plan.supplyBuffer && (
                <p>Supply buffer · {j.plan.supplyBuffer}</p>
              )}
              {j.timing?.remaining !== undefined && (
                <p>Supply at validation · {j.timing.remaining}</p>
              )}
              {j.timing?.race && (
                <p>
                  Block position #{j.timing.race.position} · Inclusion{' '}
                  {j.timing.race.inclusion === undefined
                    ? 'unknown'
                    : j.timing.race.inclusion + ' s'}{' '}
                  · Other mint transactions in block{' '}
                  {j.timing.race.others ?? 'unknown'} · Ahead{' '}
                  {j.timing.race.ahead ?? 'unknown'}
                </p>
              )}
              {j.releasedAt && (
                <p>
                  {j.plan.gasCeiling ? 'First send' : 'Release'} ·{' '}
                  {Date.parse(j.releasedAt) - j.plan.starts * 1000} ms after
                  start
                  {j.updatedAt &&
                    ['minted', 'reverted', 'review'].includes(j.status) &&
                    j.gasWei &&
                    ' · Receipt detected ' +
                      (
                        (Date.parse(j.updatedAt) - Date.parse(j.releasedAt)) /
                        1000
                      ).toFixed(1) +
                      ' s later'}
                </p>
              )}
              {j.watch && <p>Preflight · {j.watch}</p>}
              {['blocked', 'expired', 'review', 'reverted'].includes(
                j.status,
              ) && <p>{advice(j.note)}</p>}
              {j.plan.gasCeiling && (
                <p>
                  Tip{' '}
                  {formatGwei(exactMint(j.plan, address).maxPriorityFeePerGas)}{' '}
                  gwei · ceiling {j.plan.gasCeiling} gwei · speed-up limit{' '}
                  {j.plan.maxBump ?? 0}% · budget {j.plan.budget} ETH
                </p>
              )}
              {j.timing && (
                <details>
                  <summary>
                    Phase {j.timing.version ?? '7.1'} · Validation{' '}
                    {j.timing.validation} ms
                  </summary>
                  <p>
                    {j.timing.slowest && (
                      <>
                        {' '}
                        {j.timing.outlier
                          ? 'Over target'
                          : 'Longest stage'} · {j.timing.slowest} · Wake{' '}
                        {j.timing.wake} ms ·{' '}
                        {j.timing.prechecked
                          ? 'Benchmark interface prechecked'
                          : 'Live interface check'}
                        <br />
                      </>
                    )}
                    {j.timing.validations ? 'Validation RPC' : 'Preferred RPC'}{' '}
                    · {j.timing.preferred} · Database {j.timing.claim} ms ·
                    Relay wait {j.timing.relayWait} ms
                  </p>
                  <p>
                    Parallel checks from start ·{' '}
                    {Object.entries(j.timing.checks)
                      .map(([k, v]) => k + ' ' + v + ' ms')
                      .join(' · ')}
                  </p>
                  {j.timing.signedFallback != null && (
                    <p>
                      Signed fallback ×{j.timing.signedFallback} ·{' '}
                      {j.timing.usedFallback ? 'submitted' : 'unused'}
                    </p>
                  )}
                  {j.timing.warmDbMs != null && (
                    <p>Database warm-up · {j.timing.warmDbMs} ms</p>
                  )}
                  {j.timing.validations?.map((v) => (
                    <p key={v.host}>
                      {v.host} ·{' '}
                      {v.state === 'pending'
                        ? 'still running at decision'
                        : v.state}{' '}
                      · {v.ms} ms
                      {Object.entries(v.checks).map(
                        ([key, ms]) => ' · ' + key + ' ' + ms + ' ms',
                      )}
                    </p>
                  ))}
                  {j.timing.probes.map((p) => (
                    <p key={p.host}>
                      {p.host} · {p.ok ? 'block ' + p.block : 'unavailable'} ·{' '}
                      {p.ms} ms{' '}
                      {p.score != null && <>· Smoothed {p.score} ms</>}
                    </p>
                  ))}
                </details>
              )}
              {!!j.deliveries?.length && (
                <details>
                  <summary>
                    Discord ·{' '}
                    {
                      j.deliveries.filter((d) => d.status === 'delivered')
                        .length
                    }{' '}
                    / {j.deliveries.length} delivered
                  </summary>
                  {j.deliveries.map((d) => (
                    <p key={d.key}>
                      {d.event} ·{' '}
                      {new Date(d.deliveredAt ?? d.at).toLocaleString()} ·{' '}
                      {d.link?.startsWith('https://discord.com/channels/') ? (
                        <a target="_blank" rel="noreferrer" href={d.link}>
                          Receipt ↗
                        </a>
                      ) : (
                        'Unconfirmed'
                      )}
                    </p>
                  ))}
                </details>
              )}
              <code>{j.plan.contract}</code>
              <p>
                Maximum {formatEther(costs(j.plan).total)} ETH · {j.plan.fee}{' '}
                gwei · nonce {j.plan.nonce}
              </p>
              {j.attempts > 0 && (
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={explorer + 'tx/' + j.txHash}
                >
                  Transaction ↗
                </a>
              )}
              {j.priorHash && (
                <a href={explorer + 'tx/' + j.priorHash}>
                  Alternate transaction ↗
                </a>
              )}
              {j.gasWei && (
                <p>Gas paid {formatEther(BigInt(j.gasWei))} test ETH</p>
              )}
              {j.status === 'pending' &&
                !j.priorHash &&
                !!j.plan.maxBump &&
                j.plan.gasCeiling &&
                parseGwei(j.plan.gasCeiling) > parseGwei(j.plan.fee) &&
                current?.enabled &&
                expires(j.plan) * 1000 > now && (
                  <button
                    disabled={disabled}
                    onClick={() => run(() => speedUp(j))}
                  >
                    Check competition & review speed-up
                  </button>
                )}
              {['blocked', 'expired'].includes(j.status) &&
                !j.releasedAt &&
                j.attempts === 0 && (
                  <details>
                    <summary>
                      Recover unsent mint · nonce {j.plan.nonce}
                    </summary>
                    <p>
                      No submission recorded. Check wallet history before
                      retrying. Rebuild missed orders in start order, using a
                      fresh signature for each. A saved copy of an external
                      signature may still be valid.
                    </p>
                    <button
                      disabled={
                        disabled ||
                        !current?.enabled ||
                        queue.length >= queueSize ||
                        queue.some((x) => x.status !== 'armed')
                      }
                      onClick={() => recover(j)}
                    >
                      Prepare fresh draft
                    </button>
                  </details>
                )}
              {j.status === 'armed' && j.id === tail?.id && (
                <button disabled={busy} onClick={() => run(() => cancel(j))}>
                  Cancel &amp; edit
                </button>
              )}
              {j.status === 'cancelled' && !live && (
                <details>
                  <summary>Invalidate the signed nonce</summary>
                  <p>
                    Cancellation deletes the queued transaction. To make any
                    copy unusable, spend its nonce with a zero-value
                    self-transfer. This costs test gas.
                  </p>
                  <button
                    disabled={disabled}
                    onClick={() => run(() => invalidate(j))}
                  >
                    Review invalidation
                  </button>
                </details>
              )}
            </article>
          ))}
          <button
            className={s.secondary}
            disabled={disabled}
            onClick={() =>
              run(async () => {
                refresh();
                return 'Activity refreshed.';
              })
            }
          >
            Refresh activity
          </button>
        </section>
      )}
    </>
  );
}
