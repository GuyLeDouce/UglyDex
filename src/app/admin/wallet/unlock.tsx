'use client';
import { useState } from 'react';
import { stringToHex } from 'viem';
import styles from './wallet.module.css';
export default function Unlock() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  async function unlock() {
    setBusy(true);
    try {
      const provider = (
        window as unknown as {
          ethereum?: {
            request: (args: {
              method: string;
              params?: string[];
            }) => Promise<unknown>;
          };
        }
      ).ethereum;
      if (!provider) {
        setNotice('Open this page in the browser inside your admin wallet.');
        return;
      }
      setNotice('Select your approved Ethereum account.');
      const [address] = (await provider.request({
        method: 'eth_requestAccounts',
      })) as string[];
      const post = (data: object) =>
        fetch('/api/auth/admin-wallet', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ address, ...data }),
          cache: 'no-store',
          redirect: 'error',
        });
      const r = await post({ action: 'challenge' });
      if (r.status === 404) {
        setNotice(
          'Switch to an approved admin wallet linked to this profile, then try again.',
        );
        return;
      }
      if (!r.ok) throw Error();
      const { nonce, message } = await r.json();
      setNotice('Review and sign the administrator login message.');
      const signature = await provider.request({
        method: 'personal_sign',
        params: [stringToHex(message), address],
      });
      const verified = await post({ action: 'verify', nonce, signature });
      if (!verified.ok) throw Error();
      window.location.replace('/admin/wallet');
    } catch {
      setNotice(
        'Sign-in was cancelled or expired. Request a new signature to try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className={styles.shell}>
      <small>UGLYDEX / ADMIN</small>
      <h1>Ugly Wallet</h1>
      <section>
        <h2>Confirm admin access</h2>
        <p>
          You’re signed in as a collector. Sign with your approved Ethereum
          wallet to open the admin tools.
        </p>
        <p>This login won’t create a wallet, move funds or cost gas.</p>
        <button disabled={busy} onClick={unlock}>
          Sign in as admin
        </button>
        <p role="status">{notice}</p>
      </section>
    </main>
  );
}
