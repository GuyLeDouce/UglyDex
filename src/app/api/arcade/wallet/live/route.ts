import { arcadeApiGuard, arcadeJson } from '@/server/arcade-http';
import { liveArcadeCharm } from '@/server/arcade-charm-live';
import { rateLimit } from '@/server/auth';
import { jsonBody } from '@/server/http';

export const dynamic = 'force-dynamic';

/** Explicit owner action; actual DRIP read, no balance mutation. */
export async function POST(request: Request) {
  const access = await arcadeApiGuard(request, true, 'owner');
  if (access instanceof Response) return access;
  try {
    const body = await jsonBody(request, 128);
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).length !== 0
    )
      return arcadeJson({ error: 'Invalid request' }, 400);
  } catch {
    return arcadeJson({ error: 'Invalid request' }, 400);
  }
  try {
    await rateLimit('arcade-live-charm', access.collectorId, 3);
  } catch {
    return arcadeJson({ available: false, reason: 'rate_limited' }, 429);
  }
  return arcadeJson(await liveArcadeCharm(access));
}
