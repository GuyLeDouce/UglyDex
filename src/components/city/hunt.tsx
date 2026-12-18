import Link from 'next/link';
import { personalizedCandidates } from '@/server/dex';
import { db } from '@/server/db';
import { catalogScope, currentCollectionScope } from '@/server/collections';
import { Artwork } from '../artwork';
import { squigArtwork } from '@/domain/assets';
export async function Hunt({ id, at }: { id: string; at: string }) {
  const map = await personalizedCandidates(id, at);
  if (!map) return null;
  const top = Object.entries(map)
    .filter(([, c]) => !c.owned && (c.missingTraits || c.sets.length))
    .sort(
      ([a, x], [b, y]) =>
        y.missingTraits - x.missingTraits ||
        y.sets.length - x.sets.length ||
        +a - +b,
    )
    .slice(0, 80);
  if (!top.length) return null;
  const rows = await db().squig.findMany({
    where: {
      ...catalogScope,
      NOT: await currentCollectionScope(id),
      tokenId: { in: top.map(([n]) => +n) },
      ownerships: { some: { isCurrent: true } },
      activities: {
        none: {
          sourceType: 'maw',
          eventType: 'MAW_DIGESTED',
          recordStatus: 'ACTIVE',
        },
      },
    },
    select: { tokenId: true },
  });
  const ids = new Set(rows.map((r) => r.tokenId));
  const picks = top.filter(([n]) => ids.has(+n)).slice(0, 3);
  if (!picks.length) return null;
  return (
    <div className="uc-hunt">
      {picks.map(([n, c]) => (
        <Link href={'/squig/' + n} key={n}>
          <Artwork src={squigArtwork(+n)} alt="" sizes="112px" />
          <div>
            <strong>Squig #{n}</strong>
            <span>New traits · {c.missingTraits}</span>
            <span>Sets advanced · {c.sets.length}</span>
            <b>Open Passport ↗</b>
          </div>
        </Link>
      ))}
    </div>
  );
}
