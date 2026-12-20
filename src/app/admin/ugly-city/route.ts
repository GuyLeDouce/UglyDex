import { advance } from '@/server/city-lobby';
import { charmBalance } from '@/server/drip-sync';
import { createDecipheriv, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { db } from '@/server/db';
import {
  activeAddresses,
  ownedScope,
  catalogScope,
} from '@/server/collections';
import { adminActor } from '@/server/admin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const headers = new Headers({
    'Cache-Control': 'private, no-store, max-age=0',
    'Content-Type': 'text/html; charset=utf-8',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'X-Frame-Options': 'DENY',
    Vary: 'Origin, Cookie',
  });
  const origin = request.headers.get('origin');
  if (
    request.headers.get('host') !== 'uglydex.com' ||
    (origin &&
      !['https://play.uglydex.com', 'https://uglydex.com'].includes(origin))
  ) {
    return new Response(null, { status: 403, headers });
  }
  if (origin === 'https://play.uglydex.com') {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Credentials', 'true');
  }
  const actor = await adminActor();
  if (!actor) {
    return new Response(
      '<meta name="viewport" content="width=device-width,initial-scale=1"><body style="background:#14112a;color:white;font:18px system-ui;padding:10%"><h1>Admin access required</h1><p>Sign in to UglyDex with your admin Discord account, then reopen this page.</p><a style="color:cyan" href="https://uglydex.com/connect">Open UglyDex</a></body>',
      { status: 403, headers },
    );
  }
  try {
    if (new URL(request.url).searchParams.has('save')) {
      const collectorId = actor.slice(actor.indexOf(':') + 1);
      const record = await db().citySave.findUnique({
        where: { collectorId },
        select: { revision: true, payload: true, updatedAt: true },
      });
      headers.set('Content-Type', 'application/json');
      return Response.json(
        { account: accountKey(collectorId), record },
        { headers },
      );
    }
    if (new URL(request.url).searchParams.get('wardrobe') === '1') {
      // Both actor forms carry the collector ID of the authorized session.
      const collectorId = actor.slice(actor.indexOf(':') + 1);
      const wallets = await activeAddresses(collectorId);
      const [catalog, held] = await Promise.all([
        db().squig.findMany({
          where: catalogScope,
          select: {
            tokenId: true,
            og: true,
            traits: { select: { traitType: true, value: true } },
          },
          orderBy: { tokenId: 'asc' },
        }),
        wallets.length
          ? db().squig.findMany({
              where: { ...catalogScope, ...ownedScope(wallets) },
              select: { tokenId: true },
            })
          : [],
      ]);
      const mine = new Set(held.map((t) => t.tokenId));
      const rows = new Map<string, [string, string, number, number, number]>();
      for (const token of catalog) {
        for (const trait of token.traits) {
          const slot = trait.traitType.trim();
          const value = trait.value.trim();
          if (!slot || !value) continue;
          const id = JSON.stringify([slot, value]);
          const row =
            rows.get(id) ??
            ([slot, value, token.tokenId, 0, 0] as [
              string,
              string,
              number,
              number,
              number,
            ]);
          if (mine.has(token.tokenId) && !row[3]) row[3] = token.tokenId;
          row[4]++;
          rows.set(id, row);
        }
      }
      if (catalog.length < 4444 || rows.size < 300)
        throw new Error('Incomplete catalogue');
      headers.set('Content-Type', 'application/json; charset=utf-8');
      return Response.json(
        {
          roster: catalog
            .filter((t) => mine.has(t.tokenId))
            .map((t) => ({
              no: t.tokenId,
              og: !!t.og,
              traits: t.traits.map((a) => [a.traitType.trim(), a.value.trim()]),
            })),
          rows: Array.from(rows.values()),
          tokens: mine.size,
          linked: wallets.length > 0,
        },
        { headers },
      );
    }
    const key = process.env.CITY_PREVIEW_KEY_12;
    if (!key || !/^[a-f0-9]{64}$/.test(key)) throw new Error();
    const data = await readFile(process.cwd() + '/assets/private/city.enc');
    const decrypt = createDecipheriv(
      'aes-256-gcm',
      Buffer.from(key, 'hex'),
      data.subarray(0, 12),
    );
    decrypt.setAuthTag(data.subarray(-16));
    const html = gunzipSync(
      Buffer.concat([decrypt.update(data.subarray(12, -16)), decrypt.final()]),
    );
    headers.set('X-City-Preview', '12');
    headers.set('Access-Control-Expose-Headers', 'X-City-Preview');
    return new Response(html.toString('utf8'), { headers });
  } catch {
    return new Response('Preview unavailable', { status: 503, headers });
  }
}

function accountKey(id: string) {
  return createHash('sha256')
    .update('city-save:' + id)
    .digest('hex')
    .slice(0, 32);
}

export async function POST(request: Request) {
  const headers = {
    'Cache-Control': 'private, no-store',
    'Access-Control-Allow-Origin': 'https://play.uglydex.com',
    'Access-Control-Allow-Credentials': 'true',
    Vary: 'Origin, Cookie',
  };
  const fail = (status: number) => new Response(null, { headers, status });
  if (
    request.headers.get('host') !== 'uglydex.com' ||
    request.headers.get('origin') !== 'https://play.uglydex.com'
  )
    return fail(403);
  const actor = await adminActor();
  if (!actor) return fail(403);
  const collectorId = actor.slice(actor.indexOf(':') + 1);
  if (Number(request.headers.get('content-length')) > 524288) return fail(413);
  try {
    const raw = await request.text();
    if (raw.length > 524288) return fail(413);
    const data = JSON.parse(raw);
    const { account, revision, payload } = data;
    if (account !== accountKey(collectorId)) return fail(403);
    if (new URL(request.url).searchParams.has('online')) {
      if (raw.length > 5000) return fail(413);
      if (data.op === 'charm') {
        const view = await charmBalance(collectorId);
        return Response.json(
          {
            balance: view.balance == null ? null : String(view.balance),
            stale: view.stale,
          },
          { headers },
        );
      }
      let holder = false;
      if (data.op === 'duel' || data.op === 'accept') {
        const wallets = await activeAddresses(collectorId);
        holder =
          !!wallets.length &&
          !!(await db().squig.findFirst({
            where: { ...catalogScope, ...ownedScope(wallets) },
            select: { tokenId: true },
          }));
      }
      const result = await db().$transaction(async (tx) => {
        const [row] = await tx.$queryRaw<
          { state: Parameters<typeof advance>[0] }[]
        >`SELECT "state" FROM "CityLobby" WHERE "id"=1 FOR UPDATE`;
        if (!row) throw Error('Lobby unavailable');
        const output = advance(row.state, account.slice(0, 16), data, holder);
        await tx.$executeRaw`UPDATE "CityLobby" SET "state"=${JSON.stringify(row.state)}::jsonb WHERE "id"=1`;
        return output;
      });
      return Response.json(result, { headers });
    }
    if (
      !Number.isSafeInteger(revision) ||
      revision < 0 ||
      !payload ||
      payload.format !== 9 ||
      !Number.isInteger(payload.hero) ||
      payload.hero < 0 ||
      payload.hero > 5 ||
      !Number.isInteger(payload.step) ||
      payload.step < 0 ||
      payload.step > 13 ||
      !Number.isInteger(payload.room) ||
      payload.room < 0 ||
      payload.room > 17 ||
      !Number.isInteger(payload.x) ||
      !Number.isInteger(payload.y) ||
      !Array.isArray(payload.visited) ||
      !Array.isArray(payload.cases)
    )
      return fail(400);
    const result =
      revision === 0
        ? await db().citySave.createMany({
            data: [{ collectorId, payload }],
            skipDuplicates: true,
          })
        : await db().citySave.updateMany({
            where: { collectorId, revision },
            data: {
              revision: { increment: 1 },
              payload,
              updatedAt: new Date(),
            },
          });
    if (!result.count) return fail(409);
    return Response.json({ revision: revision + 1 }, { headers });
  } catch {
    return fail(400);
  }
}
