import { marketOpen } from '@/domain/market-launch';
import { queueCharmRefresh } from '@/server/drip-sync';
import {
  shopper,
  browse,
  marketInput,
  marketRequest,
} from '@/server/claim-portal';
import { rateLimit, requireOrigin } from '@/server/auth';
import { jsonBody } from '@/server/http';
const reply = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' },
  });
async function handle(req: Request) {
  if (!marketOpen() || new URL(req.url).searchParams.has('view'))
    return reply({}, 404);
  const buy = req.method === 'POST';
  const actor = await shopper().catch(() => null);
  if (!actor) {
    if (buy) return reply({}, 403);
    try {
      return reply(await browse());
    } catch {
      return reply({}, 503);
    }
  }
  if (buy) {
    try {
      requireOrigin(req);
    } catch {
      return reply({}, 403);
    }
    if (
      req.headers.get('sec-fetch-site') === 'cross-site' ||
      req.headers.get('content-type') !== 'application/json'
    )
      return reply({}, 403);
  }
  try {
    await rateLimit('market-' + req.method, actor.id, buy ? 6 : 30);
  } catch {
    return reply({}, 429);
  }
  try {
    if (!buy) return reply(await marketRequest(actor));
    const parsed = marketInput.safeParse(await jsonBody(req, 512));
    if (!parsed.success) return reply({}, 400);
    const result = await marketRequest(actor, parsed.data);
    await queueCharmRefresh(actor.id).catch(() => {});
    return reply(result);
  } catch {
    return reply({}, 503);
  }
}
export { handle as GET, handle as POST };
