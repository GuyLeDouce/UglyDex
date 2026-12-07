import { notFound } from 'next/navigation';
import { ArcadeMawExchange } from '@/components/arcade-maw-exchange';
import { arcadeWithdrawalAccess } from '@/server/arcade-bridge';
import { mawExchangeView } from '@/server/arcade-maw-exchange';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Withdraw Arcade credits',
  robots: { index: false, follow: false },
};

export default async function ArcadeWithdrawalPage() {
  const access = await arcadeWithdrawalAccess().catch(() => null);
  const view = access && (await mawExchangeView(access).catch(() => null));
  if (!view) notFound();
  return (
    <div className="stack">
      <h1>Withdraw Arcade credits</h1>
      <ArcadeMawExchange initial={view} withdrawOnly />
    </div>
  );
}
