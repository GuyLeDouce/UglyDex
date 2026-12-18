import { CityShell } from './shell';
import { collectorAvatar } from '@/server/collector-avatar';
import { artworkUrl } from '@/domain/artwork-delivery';
import { charmBalance } from '@/server/drip-sync';
import { db } from '@/server/db';
import { currentSession } from '@/server/auth';
import { notFound } from 'next/navigation';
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
  const session = await currentSession();
  if (!session) notFound();
  const id = session.collectorId;
  const profile = await db().collector.findUniqueOrThrow({
    where: { id },
    select: { avatar: true, discordTrackingConsent: true },
  });
  const [avatar, points] = await Promise.all([
    collectorAvatar(id, profile.avatar),
    claim && profile.discordTrackingConsent
      ? charmBalance(id, false).catch(() => null)
      : null,
  ]);
  return (
    <CityShell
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
