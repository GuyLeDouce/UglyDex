import { marketOpen } from '@/domain/market-launch';
import { AdminShortcuts } from '../admin-shortcuts';
import { CityShell } from './shell';
import { collectorAvatar } from '@/server/collector-avatar';
import { artworkUrl } from '@/domain/artwork-delivery';
import { charmBalance } from '@/server/drip-sync';
import { db } from '@/server/db';
import { currentSession } from '@/server/auth';
import { adminActor } from '@/server/admin';
export async function CityLayout({
  children,
  slug,
  claim,
  arcade,
}: {
  children: React.ReactNode;
  slug: string | null;
  claim: boolean;
  arcade: boolean;
}) {
  const session = await currentSession().catch(() => null);
  if (!session)
    return (
      <CityShell
        shop={marketOpen()}
        signedIn={false}
        admin={false}
        avatar={null}
        balance={null}
        slug={null}
        arcade={arcade}
        claim={false}
      >
        {children}
      </CityShell>
    );
  const id = session.collectorId;
  const profile = await db().collector.findUnique({
    where: { id },
    select: { avatar: true, discordTrackingConsent: true },
  });
  const [admin, avatar, points] = await Promise.all([
    adminActor().catch(() => null),
    profile ? collectorAvatar(id, profile.avatar).catch(() => null) : null,
    claim && profile?.discordTrackingConsent
      ? charmBalance(id, false).catch(() => null)
      : null,
  ]);
  return (
    <CityShell
      shop={marketOpen()}
      signedIn
      admin={Boolean(admin)}
      shortcuts={
        admin ? (
          <AdminShortcuts
            actor={admin}
            city
            market={claim}
            inventory={claim && !!profile?.discordTrackingConsent}
          />
        ) : null
      }
      slug={slug}
      arcade={arcade}
      claim={claim}
      avatar={avatar ? artworkUrl(avatar.tokenId, 96) : null}
      balance={
        points?.balance != null
          ? Number(points.balance).toLocaleString('en-CA')
          : null
      }
    >
      {children}
    </CityShell>
  );
}
