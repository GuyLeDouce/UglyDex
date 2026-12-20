import { avatarSquigId } from '@/server/collector-avatar';
import { advance, type Presence } from '@/server/city-lobby';
import { charmBalance } from '@/server/drip-sync';
import { createHash } from 'node:crypto';
import { db } from '@/server/db';
import {
  activeAddresses,
  ownedScope,
  catalogScope,
} from '@/server/collections';
import { currentSession, rateLimit } from '@/server/auth';
import { adminActor } from '@/server/admin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const play = 'https://play.uglydex.com';
const headers = {
  'Access-Control-Allow-Origin': play,
  'Access-Control-Allow-Credentials': 'true',
  'Cache-Control': 'private, no-store',
  Vary: 'Origin, Cookie',
  'X-Content-Type-Options': 'nosniff',
};
const fail = (status: number) => new Response(null, { status, headers });
function accountKey(id: string) {
  return createHash('sha256')
    .update('city-save:' + id)
    .digest('hex')
    .slice(0, 32);
}
async function identify() {
  const s = await currentSession();
  if (!s?.credentialFingerprint) return null;
  if (s.authMethod === 'WORK_ADMIN')
    return (await adminActor()) ? s.collectorId : null;
  return s.authMethod === 'WALLET_SIWE' || s.authMethod === 'DISCORD_OAUTH'
    ? s.collectorId
    : null;
}
function allowed(req: Request) {
  return (
    req.headers.get('host') === 'uglydex.com' &&
    req.headers.get('origin') === play
  );
}
async function throttle(id: string, name: string, max: number) {
  try {
    await rateLimit('city-' + name, id, max);
    return true;
  } catch {
    return false;
  }
}
async function readCatalogue() {
  const all = await db().squig.findMany({
    where: catalogScope,
    select: {
      tokenId: true,
      og: true,
      traits: { select: { traitType: true, value: true } },
    },
    orderBy: { tokenId: 'asc' },
  });
  if (all.length < 4444) throw Error('Incomplete catalogue');
  return all;
}
let pending: ReturnType<typeof readCatalogue> | undefined;
let expires = 0;
function catalogue() {
  if (!pending || Date.now() > expires) {
    expires = Date.now() + 300000;
    pending = readCatalogue().catch((e) => {
      pending = undefined;
      throw e;
    });
  }
  return pending;
}
export async function GET(request: Request) {
  if (!allowed(request)) return fail(403);
  try {
    const collectorId = await identify();
    if (!collectorId) return fail(401);
    if (!(await throttle(collectorId, 'get', 50))) return fail(429);
    const params = new URL(request.url).searchParams,
      account = accountKey(collectorId);
    if (params.has('save')) {
      const record = await db().citySave.findUnique({
        where: { collectorId },
        select: { revision: true, payload: true, updatedAt: true },
      });
      return Response.json({ account, record }, { headers });
    }
    if (params.has('wardrobe')) {
      const wallets = await activeAddresses(collectorId);
      const [catalog, held, profile] = await Promise.all([
        catalogue(),
        wallets.length
          ? db().squig.findMany({
              where: { ...catalogScope, ...ownedScope(wallets) },
              select: { tokenId: true },
              orderBy: [
                { mawRank: { sort: 'asc', nulls: 'last' } },
                { tokenId: 'asc' },
              ],
            })
          : [],
        params.has('pfp') && wallets.length
          ? db().collector.findUnique({
              where: { id: collectorId },
              select: { avatar: true },
            })
          : null,
      ]);
      const selected = avatarSquigId(profile?.avatar ?? null);
      const mine = new Set(held.map((t) => t.tokenId));
      const isEquipment = (slot: string) =>
        slot.trim().toLowerCase() !== 'background';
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
      const profileToken = profile
        ? selected && mine.has(selected)
          ? selected
          : (held[0]?.tokenId ?? null)
        : null;
      return Response.json(
        {
          account,
          profileToken,
          roster: catalog
            .filter((t) => mine.has(t.tokenId))
            .map((t) => ({
              no: t.tokenId,
              og: !!t.og,
              traits: t.traits
                .filter((t) => isEquipment(t.traitType))
                .map((a) => [a.traitType.trim(), a.value.trim()]),
            })),
          rows: Array.from(rows.values()).filter(([slot]) => isEquipment(slot)),
          tokens: mine.size,
          linked: wallets.length > 0,
        },
        { headers },
      );
    }
    return fail(404);
  } catch {
    return fail(503);
  }
}
async function ownedType(id: string, token: unknown) {
  if (
    typeof token !== 'number' ||
    !Number.isInteger(token) ||
    token < 1 ||
    token > 4444
  )
    return 0;
  const wallets = await activeAddresses(id);
  if (!wallets.length) return 0;
  const squig = await db().squig.findFirst({
    where: { ...catalogScope, ...ownedScope(wallets), tokenId: token },
    select: { traits: { select: { traitType: true, value: true } } },
  });
  if (!squig) return 0;
  const trait = (slot: string) =>
    squig.traits.find((t) => t.traitType.trim() === slot)?.value.trim() || '';
  const k = ['', 'Squig', 'Squig Elf', 'Amphibian', 'Zombie', 'Robot'].indexOf(
      trait('Type'),
    ),
    star = trait('Legend');
  return k > 0
    ? k
    : /Elf/.test(star)
      ? 2
      : /Zombie/.test(star)
        ? 4
        : /Slime|Shark/.test(star)
          ? 3
          : /Robot|Power/.test(star)
            ? 5
            : 1;
}
async function readBody(request: Request, max: number) {
  const stream = request.body?.getReader();
  if (!stream) throw Error();
  let size = 0,
    body = '';
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await stream.read();
    if (done) break;
    if ((size += value.byteLength) > max) {
      await stream.cancel();
      throw Error();
    }
    body += decoder.decode(value, { stream: true });
  }
  return JSON.parse(body + decoder.decode(), (k, v) => {
    if (
      ['__proto__', 'constructor', 'prototype'].includes(k) ||
      /[<>]/.test(k) ||
      (typeof v === 'string' && /[<>]/.test(v))
    )
      throw Error();
    return v;
  });
}
export async function POST(request: Request) {
  if (!allowed(request)) return fail(403);
  const collectorId = await identify();
  if (!collectorId) return fail(401);
  const params = new URL(request.url).searchParams,
    online = params.has('online');
  if (!online && !params.has('save')) return fail(404);
  if (
    !(await throttle(collectorId, online ? 'live' : 'save', online ? 90 : 60))
  )
    return fail(429);
  try {
    const data = await readBody(request, online ? 4096 : 524288);
    const { account, revision, payload } = data;
    if (account !== accountKey(collectorId)) return fail(403);
    if (online) {
      const op = data.op;
      if (op === 'charm') {
        if (!(await throttle(collectorId, 'balance', 6))) return fail(429);
        const view = await charmBalance(collectorId);
        return Response.json(
          {
            balance: view.balance == null ? null : String(view.balance),
            stale: view.stale,
          },
          { headers },
        );
      }
      if (
        ![
          'ping',
          'join',
          'refresh',
          'leave',
          'home',
          'signal',
          'duel',
          'swap',
          'accept',
          'cancel',
          'move',
          'forfeit',
        ].includes(op)
      )
        return fail(400);
      const alias = String(account).slice(0, 16);
      if (
        ['swap', 'duel'].includes(op) &&
        !(await throttle(collectorId, 'invite', 8))
      )
        return fail(429);
      const now = Date.now();
      const own =
        op === 'duel' || op === 'accept'
          ? await ownedType(collectorId, data.token)
          : 0;
      if (op === 'duel' && !own) return fail(422);
      if (own) data.pos.h = own;
      const write =
        op !== 'ping' && op !== 'refresh' && op !== 'leave' && op !== 'home';
      const result = await db().$transaction(async (tx) => {
        type Row = { state: Parameters<typeof advance>[0] };
        const [row] = write
          ? await tx.$queryRaw<
              Row[]
            >`SELECT state FROM "CityLobby" WHERE id=1 FOR UPDATE`
          : await tx.$queryRaw<Row[]>`SELECT state FROM "CityLobby" WHERE id=1`;
        if (!row) throw Error();
        const active = await tx.$queryRaw<
          Presence[]
        >`SELECT "alias","position" FROM "CityPresence" WHERE "seen">CURRENT_TIMESTAMP - interval '16 seconds' ORDER BY "seen" DESC LIMIT 150`;
        if (op === 'accept') {
          const offer = row.state.offers?.find(
            (o) => o.id === data.id && o.b === alias,
          );
          if (offer?.kind === 'duel') {
            const [peer] = await tx.$queryRaw<
              { collectorId: string }[]
            >`SELECT "collectorId" FROM "CityPresence" WHERE alias=${offer.a} AND "seen">CURRENT_TIMESTAMP - interval '16 seconds'`;
            if (
              !own ||
              !peer ||
              !(await ownedType(peer.collectorId, offer.token))
            )
              throw Error('Holdings changed');
          }
        }
        const output = advance(row.state, alias, data, !!own, now, active);
        const pos = row.state.people![alias].pos;
        if (op === 'leave')
          await tx.$executeRaw`DELETE FROM "CityPresence" WHERE alias=${alias}`;
        else
          await tx.$executeRaw`INSERT INTO "CityPresence" ("alias","collectorId","position") VALUES (${alias},${collectorId}::uuid,${JSON.stringify(pos)}::jsonb) ON CONFLICT ("alias") DO UPDATE SET "seen"=CURRENT_TIMESTAMP,"position"=EXCLUDED."position" WHERE "CityPresence"."collectorId"=EXCLUDED."collectorId"`;
        if (write)
          await tx.$executeRaw`UPDATE "CityLobby" SET state=${JSON.stringify(row.state)}::jsonb WHERE id=1`;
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
      !Number.isInteger(payload.zone) ||
      payload.zone < -1 ||
      payload.zone > 4 ||
      !Number.isInteger(payload.token) ||
      payload.token < 0 ||
      payload.token > 4444 ||
      !Array.isArray(payload.health) ||
      !Array.isArray(payload.inventory) ||
      !payload.fighters ||
      !Array.isArray(payload.visited) ||
      !Array.isArray(payload.cases)
    )
      return fail(400);
    if (
      payload.token &&
      (await ownedType(collectorId, payload.token)) !== payload.hero
    )
      return fail(422);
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
