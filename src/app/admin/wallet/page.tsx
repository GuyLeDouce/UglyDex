import { notFound } from 'next/navigation';
import Unlock from './unlock';
import { adminActor, adminLoginCandidate } from '@/server/admin';
import Wallet from './loader';
import styles from './wallet.module.css';

export default async function Page() {
  if (!(await adminActor())?.startsWith('collector:')) {
    if (await adminLoginCandidate()) return <Unlock />;
    notFound();
  }
  const appId = process.env.PRIVY_APP_ID?.trim();
  return (
    <div className={styles.shell}>
      <small>UGLY LABS　/　ADMIN ONLY　·　SEPOLIA</small>
      <h1>
        Ugly <span>Agent</span>
      </h1>
      <p>Mission Control　/　Test assets only</p>
      {appId && !process.env.PRIVY_APP_SECRET && (
        <p>Wallet creation locked. Server configuration pending.</p>
      )}
      {appId ? (
        <Wallet appId={appId} />
      ) : (
        <section>
          <h2>Connect Privy</h2>
          <p>
            Set PRIVY_APP_ID on the UglyDex web service to activate email login
            and wallet creation. Restrict the Privy app to your test email
            first.
          </p>
        </section>
      )}
      {!process.env.WALLET_ALCHEMY_KEY && (
        <p>Gallery offline. Set WALLET_ALCHEMY_KEY to load Sepolia NFTs.</p>
      )}
    </div>
  );
}
