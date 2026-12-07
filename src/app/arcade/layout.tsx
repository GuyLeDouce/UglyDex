import type { Metadata } from 'next';
import Link from 'next/link';
import { requireArcade } from '@/server/arcade-page';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Ugly Arcade — UglyDex',
  robots: { index: false, follow: false },
};
export default async function ArcadeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireArcade();
  return (
    <>
      <nav className="arcade-tabs" aria-label="Arcade">
        <Link href="/arcade">Lobby</Link>
        <Link href="/arcade/insquigniation">InSquigniation</Link>
        <Link href="/arcade/enter-the-maw">Enter the Maw</Link>
        <Link href="/arcade/squig-portal-hunt">Portal Hunt</Link>
        <Link href="/arcade/higher-or-uglier">Higher or Uglier</Link>
        <Link href="/arcade/wallet">Wallet</Link>
      </nav>
      <p className="arcade-banner" role="note">
        Arcade admin only. Real Credits and Practice use separate balances.
      </p>
      {children}
    </>
  );
}
