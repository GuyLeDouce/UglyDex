'use client';
import {
  PrivyProvider,
  usePrivy,
  useWallets,
  type ConnectedWallet,
} from '@privy-io/react-auth';
import { useEffect, useState, useRef } from 'react';
import {
  createPublicClient,
  createWalletClient,
  custom,
  formatEther,
  getAddress,
  stringToHex,
} from 'viem';
import { sepolia } from 'viem/chains';
import { checkBudget, testDeployment, testWallet } from './sepolia-check';
import { transfer, type NFT } from './transfer';

export default function Panel({ appId }: { appId: string }) {
  return (
    <PrivyProvider
      appId={appId}
      config={{
        loginMethods: ['email'],
        defaultChain: sepolia,
        supportedChains: [sepolia],
        embeddedWallets: {
          ethereum: { createOnLogin: 'off' },
          showWalletUIs: true,
        },
        appearance: { theme: 'dark' },
      }}
    >
      <Account />
    </PrivyProvider>
  );
}
async function check() {
  const r = await fetch('/api/admin/wallet', { cache: 'no-store' });
  if (!r.ok || !(await r.json()).enabled)
    throw Error('Sign in to UglyDex again.');
}
function Account() {
  const {
    ready,
    authenticated,
    user,
    login,
    logout,
    exportWallet,
    getAccessToken,
  } = usePrivy();
  const { wallets, ready: loaded } = useWallets();

  const [message, set] = useState('');
  const wallet = wallets.find((w) => w.walletClientType === 'privy');
  if (!ready || (authenticated && !loaded)) return <p>Checking wallet…</p>;
  if (!authenticated)
    return (
      <section>
        <h2>Unlock your wallet</h2>
        <p>
          Use your allowlisted Privy email every time. Signing in does not
          create a wallet. Creation requires a separate signature from a linked
          Ethereum wallet.
        </p>
        <button onClick={() => login()}>Sign in with email</button>
      </section>
    );
  return (
    <>
      <section>
        {user?.email?.address}{' '}
        <button onClick={() => logout()}>Lock Privy</button>
        {wallet ? (
          <button
            onClick={async () => {
              try {
                await check();
                await exportWallet({ address: wallet.address });
              } catch {
                set('Backup unavailable. Check your session and try again.');
              }
            }}
          >
            Back up key privately
          </button>
        ) : (
          <button
            disabled={message === 'Waiting for signature…'}
            onClick={async () => {
              set('Waiting for signature…');
              try {
                const provider = (
                  window as unknown as {
                    ethereum?: {
                      request: (a: {
                        method: string;
                        params?: string[];
                      }) => Promise<unknown>;
                    };
                  }
                ).ethereum;
                if (!provider) {
                  set('Open UglyDex in your linked wallet’s browser to sign.');
                  return;
                }
                const token = await getAccessToken();
                if (!token || !user) throw Error();
                const [address] = (await provider.request({
                  method: 'eth_requestAccounts',
                })) as string[];
                const post = (data: object) =>
                  fetch('/api/admin/wallet/create', {
                    method: 'POST',
                    redirect: 'error',
                    headers: {
                      Authorization: 'Bearer ' + token,
                      'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({ address, ...data }),
                  });
                const res = await post({ action: 'challenge' });
                if (res.status === 503) {
                  set('Creation locked until the server is configured.');
                  return;
                }
                if (!res.ok) {
                  set(
                    'Check that your signer is linked to your UglyDex owner account and sign in again.',
                  );
                  return;
                }
                const { message, id } = await res.json();
                if (!message.includes('Privy user: ' + user.id + '\n'))
                  throw Error();
                const signature = await provider.request({
                  method: 'personal_sign',
                  params: [stringToHex(message), address],
                });
                const created = await post({ action: 'create', id, signature });
                if (!created.ok) throw Error();
                window.location.reload();
              } catch {
                set(
                  'Approval cancelled or unconfirmed. Refresh to check before retrying.',
                );
              }
            }}
          >
            Sign to create one wallet
          </button>
        )}
        <p>{message}</p>
      </section>
      {wallet && <Dashboard key={wallet.address} wallet={wallet} />}
    </>
  );
}
async function connect(wallet: ConnectedWallet) {
  await wallet.switchChain(sepolia.id);
  const provider = await wallet.getEthereumProvider();
  const config = { chain: sepolia, transport: custom(provider) };
  const reader = createPublicClient(config);
  if ((await reader.getChainId()) !== sepolia.id) throw Error('Wrong network.');
  return { reader, writer: createWalletClient(config) };
}
function Dashboard({ wallet }: { wallet: ConnectedWallet }) {
  const address = getAddress(wallet.address);
  const [balance, setBalance] = useState('…'),
    [items, setItems] = useState<NFT[]>([]),
    [next, setNext] = useState(''),
    [gallery, setGallery] = useState('Loading NFTs…');
  const [refresh, setRefresh] = useState(0),
    [page, setPage] = useState('');
  const [nft, setNft] = useState<NFT>(),
    [to, setTo] = useState(''),
    [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false),
    [status, setStatus] = useState(''),
    [hash, setHash] = useState('');
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    connect(wallet)
      .then(({ reader }) => reader.getBalance({ address }))
      .then((v) => {
        if (active) setBalance(formatEther(v) + ' ETH');
      })
      .catch(() => {
        if (active) setBalance('Balance unavailable');
      });
    return () => {
      active = false;
    };
  }, [wallet, address, refresh]);
  useEffect(() => {
    let active = true;
    fetch(
      '/api/admin/wallet?' + new URLSearchParams({ owner: address, page }),
      { cache: 'no-store' },
    )
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (active) {
          setItems((old) => (page ? [...old, ...data.items] : data.items));
          setNext(data.next || '');
          setGallery(!page && !data.items.length ? 'No Sepolia NFTs yet.' : '');
        }
      })
      .catch(() => {
        if (active) setGallery('NFT index unavailable. Refresh to retry.');
      });
    return () => {
      active = false;
    };
  }, [address, page, refresh]);
  function reload() {
    setPage('');
    setRefresh((v) => v + 1);
  }
  function choose(token?: NFT) {
    setNft(token);
    setAmount(token ? '1' : '');
    setStatus('');
    document.getElementById('send')?.scrollIntoView({ block: 'center' });
  }
  async function send() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setStatus('Checking transaction…');
    let submitted = false;
    try {
      const tx = transfer(address, to.trim(), amount, nft);
      const { reader, writer } = await connect(wallet);
      const gas = await reader.estimateGas({ ...tx, account: address });
      const fees = await reader.estimateFeesPerGas();
      const limit = (gas * 12n) / 10n;
      const maxFee = limit * fees.maxFeePerGas;
      if ((await reader.getBalance({ address })) < tx.value + maxFee)
        throw Error('Insufficient Sepolia ETH including gas.');
      if (
        !window.confirm(
          [
            'Ethereum Sepolia',
            address,
            'Send ' +
              (nft
                ? amount +
                  ' × ' +
                  nft.type +
                  ' #' +
                  nft.id +
                  ' at ' +
                  nft.contract
                : amount + ' ETH'),
            'To ' + getAddress(to.trim()),
            'Maximum gas cost ' + formatEther(maxFee) + ' ETH',
            'Continue to signing?',
          ].join('\n'),
        )
      ) {
        setStatus('Cancelled');
        return;
      }
      await check();
      setStatus('Review in Privy…');
      const result = await writer.sendTransaction({
        ...tx,
        account: address,
        gas: limit,
        ...fees,
      });
      submitted = true;
      setHash(result);
      setStatus('Submitted. Waiting for confirmation…');
      const receipt = await reader.waitForTransactionReceipt({
        hash: result,
        timeout: 90000,
      });
      setStatus(
        receipt.status === 'success'
          ? 'Confirmed on Sepolia.'
          : 'Reverted. Check the receipt.',
      );
      setNft(undefined);
      setTo('');
      setAmount('');
      reload();
    } catch (e) {
      setStatus(
        submitted
          ? 'Confirmation pending. Check Etherscan before retrying.'
          : e instanceof Error && e.constructor === Error
            ? e.message
            : 'Could not complete transfer. Check Etherscan before retrying.',
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const [minted, setMinted] = useState(false);
  async function mintCheck() {
    if (lock.current || minted) return;
    lock.current = true;
    setBusy(true);
    setStatus('Estimating Sepolia deployment gas…');
    try {
      await check();
      const { reader, writer } = await connect(wallet);
      const tx = testDeployment(
        address,
        await reader.getChainId(),
        await reader.getTransactionCount({ address, blockTag: 'pending' }),
      );
      const gas = await reader.estimateGas({ ...tx, account: address });
      const fees = await reader.estimateFeesPerGas();
      const { limit, maximum } = checkBudget(
        gas,
        fees.maxFeePerGas,
        await reader.getBalance({ address }),
      );
      if (
        !window.confirm(
          [
            'Ethereum Sepolia · Deploy test NFTs',
            'Mint to ' + address,
            '1 ERC-721 and 3 copies of ERC-1155 #1',
            'Value: 0 ETH. No token approvals.',
            'Maximum gas cost: ' + formatEther(maximum) + ' Sepolia ETH',
            'Continue to Privy for signing?',
          ].join('\n'),
        )
      ) {
        setStatus('Test cancelled.');
        return;
      }
      await check();
      testDeployment(
        address,
        await reader.getChainId(),
        await reader.getTransactionCount({ address, blockTag: 'pending' }),
      );
      setStatus('Review the deployment in Privy…');
      const hash = await writer.sendTransaction({
        ...tx,
        account: address,
        chain: sepolia,
        gas: limit,
        ...fees,
      });
      setHash(hash);
      setMinted(true);
      setStatus('Submitted. Waiting for Sepolia…');
      const receipt = await reader.waitForTransactionReceipt({
        hash,
        timeout: 120000,
      });
      setStatus(
        receipt.status === 'success'
          ? 'Test NFTs minted. Refresh once indexing completes.'
          : 'Deployment reverted. Check history.',
      );
      reload();
    } catch (e) {
      setStatus(
        e instanceof Error && e.constructor === Error
          ? e.message
          : 'Deployment unconfirmed. Check history before retrying.',
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const explorer = 'https://sepolia.etherscan.io/';
  return (
    <>
      <section>
        <small>AVAILABLE ON SEPOLIA</small>
        <h2>{balance}</h2>
        <p>Receive test ETH and NFTs at this address</p>
        <code>{address}</code>
        <button
          onClick={() =>
            navigator.clipboard.writeText(address).then(
              () => setStatus('Address copied'),
              () => setStatus('Select the address to copy manually.'),
            )
          }
        >
          Copy address
        </button>
        <button onClick={reload}>Refresh</button>
        <a
          href={explorer + 'address/' + address}
          target="_blank"
          rel="noreferrer"
        >
          History ↗
        </a>
      </section>
      <section id="send">
        <h2>Send {nft ? nft.type + ' #' + nft.id : 'test ETH'}</h2>
        {nft && (
          <>
            <code>{nft.contract}</code>
            <button disabled={busy} onClick={() => choose()}>
              Switch to ETH
            </button>
          </>
        )}
        <label>
          Recipient
          <input
            disabled={busy}
            placeholder="0x…"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        {nft?.type !== 'ERC721' && (
          <label>
            {nft ? 'Quantity' : 'Amount in Sepolia ETH'}
            <input
              disabled={busy}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
        )}
        <button disabled={busy || !to || !amount} onClick={send}>
          Review transfer
        </button>
        {testWallet(address) &&
          !minted &&
          window.location.hash === '#sepolia-test' && (
            <aside>
              <h2>Sepolia NFT check</h2>
              <p>
                Deploy two test contracts. Mint one original and three editions
                to this wallet. Gas only.
              </p>
              <button disabled={busy} onClick={mintCheck}>
                Review test mint
              </button>
            </aside>
          )}
        <p role="status">{status}</p>
        {hash && (
          <a target="_blank" rel="noreferrer" href={explorer + 'tx/' + hash}>
            Last transaction ↗
          </a>
        )}
      </section>
      <section>
        <h2>NFTs</h2>
        <p>{gallery}</p>
        <div>
          {items.map((item) => (
            <article key={item.contract + ':' + item.id}>
              {item.image && (
                <figure
                  style={{
                    backgroundImage: 'url(' + JSON.stringify(item.image) + ')',
                  }}
                />
              )}
              <strong>
                {item.name || item.type} #{item.id}
              </strong>
              <p>
                {item.type} · ×{item.balance}
              </p>
              <a
                target="_blank"
                rel="noreferrer"
                href={explorer + 'token/' + item.contract}
              >
                Contract ↗
              </a>
              <button
                disabled={busy || !['ERC721', 'ERC1155'].includes(item.type)}
                onClick={() => choose(item)}
              >
                Send NFT
              </button>
            </article>
          ))}
        </div>
        {next && <button onClick={() => setPage(next)}>Load more</button>}
      </section>
    </>
  );
}
