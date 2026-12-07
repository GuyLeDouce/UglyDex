import 'server-only';
import { requireOrigin, rateLimit } from './auth';
import {
  arcadeAccess,
  arcadeWithdrawalAccess,
  arcadeAdminAccess,
  callArcade,
  type ArcadeAccess,
} from './arcade-bridge';
import { practiceDto, type ArcadeOperation } from '@/domain/arcade-contract';
import { jsonBody } from './http';

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
export const arcadeJson = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });

/** Fails closed: an unauthorized session gets an indistinguishable 404. */
export async function arcadeApiGuard(
  request: Request,
  mutating: boolean,
  scope: 'player' | 'owner' | 'exchange' = 'player',
): Promise<ArcadeAccess | Response> {
  const access = await (
    scope === 'owner'
      ? arcadeAdminAccess()
      : scope === 'exchange'
        ? arcadeAccess().then((access) =>
            access && (!access.practiceId || access.discordId)
              ? access
              : arcadeWithdrawalAccess(),
          )
        : arcadeAccess()
  ).catch(() => null);
  if (!access) return arcadeJson({ error: 'Not found' }, 404);
  if (mutating) {
    try {
      requireOrigin(request); // CSRF: exact canonical Origin
    } catch {
      return arcadeJson({ error: 'Not found' }, 404);
    }
    if (!request.headers.get('content-type')?.startsWith('application/json'))
      return arcadeJson({ error: 'Unsupported' }, 415);
  }
  if (request.headers.get('sec-fetch-site') === 'cross-site')
    return arcadeJson({ error: 'Not found' }, 404);
  try {
    await rateLimit('arcade', access.collectorId, 120);
  } catch {
    return arcadeJson({ error: 'Rate limited' }, 429);
  }
  return access;
}

/** Shared handler for the four explicit practice routes. */
export async function practiceRoute<T extends Record<string, unknown>>(
  request: Request,
  op: ArcadeOperation,
  parse?: (input: unknown) => T | null,
) {
  const access = await arcadeApiGuard(request, !!parse, 'owner');
  if (access instanceof Response) return access;
  let body: T | undefined;
  if (parse) {
    let raw: unknown;
    try {
      raw = await jsonBody(request, 1024);
    } catch {
      return arcadeJson({ error: 'Invalid request' }, 400);
    }
    const parsed = parse(raw);
    if (!parsed) return arcadeJson({ error: 'Invalid request' }, 400);
    body = parsed;
  }
  const r = await callArcade(access, op, body);
  if (!r.ok)
    return arcadeJson(
      { error: 'Practice unavailable', reason: r.reason },
      r.status === 403 ? 409 : r.status,
    );
  const dto = practiceDto(r.data);
  return dto
    ? arcadeJson(dto)
    : arcadeJson({ error: 'Practice unavailable', reason: 'invalid' }, 502);
}
