'use client';
import { useEffect, useRef, useState } from 'react';
type Provider = {
  request: (q: { method: string }) => Promise<unknown>;
  on?: (event: string, cb: () => void) => void;
  removeListener?: (event: string, cb: () => void) => void;
};
export default function Controls({
  owner,
  treasury,
}: {
  owner: string;
  treasury: string;
}) {
  const [message, show] = useState(
    'Compare the selected account locally. No signature required.',
  );
  const [checking, check] = useState(false);
  const generation = useRef(0);
  useEffect(() => {
    const provider = (window as Window & { ethereum?: Provider }).ethereum;
    const invalidate = () => {
      generation.current++;
      show('Wallet or network changed. Check again.');
      check(false);
    };
    const events = ['accountsChanged', 'chainChanged', 'disconnect'];
    events.forEach((e) => provider?.on?.(e, invalidate));
    return () => {
      events.forEach((e) => provider?.removeListener?.(e, invalidate));
    };
  }, []);
  async function compare() {
    const provider = (window as Window & { ethereum?: Provider }).ethereum;
    if (!provider) {
      show(
        'Open this page in a wallet browser or use a browser wallet extension.',
      );
      return;
    }
    let id = ++generation.current;
    check(true);
    try {
      await provider.request({
        method: 'eth_requestAccounts',
      });
      id = ++generation.current;
      const accounts = await provider.request({ method: 'eth_accounts' });
      const chain = await provider.request({ method: 'eth_chainId' });
      if (id !== generation.current) return;
      const account =
        Array.isArray(accounts) && typeof accounts[0] === 'string'
          ? accounts[0].toLowerCase()
          : '';
      show(
        chain !== '0x1'
          ? 'Select Ethereum mainnet and check again.'
          : account === owner.toLowerCase()
            ? 'Matches the configured collection owner.'
            : account === treasury.toLowerCase()
              ? 'Matches the configured treasury.'
              : 'No match for either configured wallet.',
      );
    } catch {
      if (id === generation.current)
        show('Wallet check cancelled or unavailable.');
    } finally {
      if (id === generation.current) check(false);
    }
  }
  return (
    <div>
      <button disabled={checking} onClick={compare}>
        {checking ? 'Checking…' : 'Check wallet'}
      </button>
      <p role="status">{message}</p>
    </div>
  );
}
