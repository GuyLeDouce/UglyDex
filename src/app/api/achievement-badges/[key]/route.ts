import { readFile } from 'node:fs/promises';
import { publicSetCollector } from '@/server/dex';
import { currentSession } from '@/server/auth';
import { progressionView } from '@/server/progression';
import {
  achievementBadgeFile,
  achievementCardArtFile,
} from '@/server/achievement-badge-assets';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params;
  const query = new URL(request.url).searchParams;
  const slug = query.get('profile');
  const collector = slug
    ? /^[a-z0-9-]{1,80}$/i.test(slug)
      ? (await publicSetCollector(slug))?.id
      : null
    : query.get('collector');
  const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
  if (
    key !== 'collector-systems-7' ||
    !collector ||
    !/^[0-9a-f-]{36}$/i.test(collector)
  )
    return new Response(null, { status: 404, headers });
  const session = await currentSession();
  const p = await progressionView(
    'COLLECTOR',
    collector,
    !!slug || session?.collectorId !== collector,
  );
  if (
    p?.status !== 'ready' ||
    !p.cards.some((c) => c.key === key && c.unlocked)
  )
    return new Response(null, { status: 404, headers });
  const cardArt = query.get('art') === 'card';
  const bytes = await readFile(
    cardArt ? achievementCardArtFile(key)! : achievementBadgeFile(key)!,
  );
  return new Response(bytes, {
    headers: {
      ...headers,
      'Content-Type': cardArt ? 'image/webp' : 'image/png',
    },
  });
}
