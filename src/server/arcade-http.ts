import 'server-only';
import { requireOrigin, rateLimit } from './auth';
import { arcadeAccess, type ArcadeAccess } from './arcade-bridge';

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
export const arcadeJson = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });

/** Fails closed: anything but a verified admin gets an indistinguishable 404. */
export async function arcadeApiGuard(
  request: Request,
  mutating: boolean,
): Promise<ArcadeAccess | Response> {
  const access = await arcadeAccess();
  if (!access) return arcadeJson({ error: 'Not found' }, 404);
  if (mutating) {
    try {
      requireOrigin(request); // CSRF: exact canonical Origin
    } catch {
      return arcadeJson({ error: 'Not found' }, 404);
    }
    if (!request.headers.get('content-type')?.startsWith('application/json'))
      return arcadeJson({ error: 'Unsupported' }, 415);
    if (request.headers.get('sec-fetch-site') === 'cross-site')
      return arcadeJson({ error: 'Not found' }, 404);
  }
  try {
    await rateLimit('arcade', access.collectorId, 120);
  } catch {
    return arcadeJson({ error: 'Rate limited' }, 429);
  }
  return access;
}
