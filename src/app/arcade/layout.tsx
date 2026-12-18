import './arcade.css';
import './concourse.css';
import type { Metadata } from 'next';
import { arcadePlayer } from '@/server/arcade-page';
import { mawPilotView } from '@/server/arcade-maw-pilot';
import { practiceWalletView } from '@/server/arcade-practice-ledger';
import { ArcadeShell } from '@/components/arcade-hud';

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
  const access = await arcadePlayer();
  if (!access)
    return (
      <ArcadeShell guest initial={{ mode: 'practice', balance: null }}>
        {children}
      </ArcadeShell>
    );
  const [real, practice] = await Promise.all([
    mawPilotView(access).catch(() => null),
    practiceWalletView(access).catch(() => null),
  ]);

  return (
    <ArcadeShell
      practiceOnly={access.discordOnly}
      initial={
        real
          ? { mode: 'real', balance: real.balanceUnits / 100 }
          : {
              mode: 'practice',
              balance: practice?.enabled ? practice.state.balance : null,
            }
      }
    >
      {children}
    </ArcadeShell>
  );
}
