import { rateLimit, requireOrigin } from '@/server/auth';
import {
  claimOperationInput,
  claimPortalActor,
  claimPortalOperation,
} from '@/server/claim-portal';
import { queueCharmRefresh } from '@/server/drip-sync';
import { jsonBody } from '@/server/http';

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });

export async function POST(request: Request) {
  const actor = await claimPortalActor().catch(() => null);
  if (!actor?.discordTrackingConsent) return reply({ error: 'Not found' }, 404);
  try {
    requireOrigin(request);
  } catch {
    return reply({ error: 'Not found' }, 404);
  }
  if (request.headers.get('sec-fetch-site') === 'cross-site')
    return reply({ error: 'Not found' }, 404);
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
    return reply({ error: 'Unsupported' }, 415);

  const raw = await jsonBody(request, 512).catch(() => null);
  const parsed = claimOperationInput.safeParse(raw);
  if (!parsed.success) return reply({ error: 'Invalid request' }, 400);
  const action = parsed.data.confirmed ? 'execute' : 'status';
  if (action === 'execute' && process.env.CHARM_CLAIM_LIVE_ENABLED !== '1') {
    return reply({ status: 'disabled' });
  }
  try {
    await rateLimit(
      `claim-portal:${action}`,
      actor.id,
      action === 'execute' ? 8 : 30,
    );
  } catch {
    return reply({ error: 'Rate limited' }, 429);
  }
  try {
    const result = await claimPortalOperation(actor, action, parsed.data);
    if (result?.status === 'completed')
      await queueCharmRefresh(actor.id).catch(() => {});
    return reply(result);
  } catch {
    return reply({ error: 'Claim service unavailable' }, 503);
  }
}
