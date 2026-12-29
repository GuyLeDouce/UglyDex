import { queueCharmRefresh } from '@/server/drip-sync';
import {
  claimPortalActor,
  marketInput,
  marketRequest,
  inventoryInput,
  walletInventory,
} from '@/server/claim-portal';
import { rateLimit, requireOrigin } from '@/server/auth';
import { jsonBody } from '@/server/http';
const reply = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' },
  });
async function handle(req: Request) {
  const actor = await claimPortalActor().catch(() => null);
  if (!actor?.admin || !actor.discordTrackingConsent) return reply({}, 404);
  const buy = req.method === 'POST';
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
  const inventory = new URL(req.url).searchParams.get('view') === 'inventory';
  try {
    await rateLimit(
      'admin-market-' + (inventory ? 'inventory-' : '') + req.method,
      actor.id,
      inventory ? 30 : buy ? 6 : 30,
    );
  } catch {
    return reply({}, 429);
  }
  try {
    if (inventory) {
      const cmd = inventoryInput.safeParse(
        buy ? await jsonBody(req, 512) : { action: 'read' },
      );
      if (!cmd.success) return reply({}, 400);
      return reply(await walletInventory(actor, cmd.data));
    }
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
