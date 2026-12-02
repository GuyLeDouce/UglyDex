import { arcadeApiGuard, arcadeJson } from '@/server/arcade-http';
import { queueCharmRefresh } from '@/server/drip-sync';
import { jsonBody } from '@/server/http';

export const dynamic = 'force-dynamic';

/** Queue a read-only balance synchronization; never debit or credit DRIP. */
export async function POST(request: Request) {
  const access = await arcadeApiGuard(request, true);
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
    const queued = await queueCharmRefresh(access.collectorId, true);
    return queued
      ? arcadeJson({ queued: true }, 202)
      : arcadeJson({ queued: false, reason: 'consent_or_cooldown' }, 409);
  } catch {
    return arcadeJson({ queued: false, reason: 'unavailable' }, 503);
  }
}
