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
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'X-Frame-Options': 'DENY',
    'Cross-Origin-Resource-Policy': 'same-origin',
    Vary: 'Cookie',
  });
  const actor = await adminActor();
  if (!actor) return new Response(null, { status: 404, headers });
  const map = new URL(request.url).searchParams.get('map');
  if (map !== null && !/^(?:[0-9]|1[0-9]|2[0-7])$/.test(map))
    return new Response(null, { status: 404, headers });

  try {
    const guestMaps = ['0', '1', '10', '11', '12', '22', '23'];
    if (map !== null && !guestMaps.includes(map)) {
      const collectorId = actor.slice(actor.indexOf(':') + 1);
      const wallets = await activeAddresses(collectorId);
      const held = wallets.length
        ? await db().squig.findFirst({
            where: { ...catalogScope, ...ownedScope(wallets) },
            select: { tokenId: true },
          })
        : null;
      if (!held) return new Response(null, { status: 404, headers });
    }
    const key = process.env.CITY_V2_REVIEW_KEY;
    if (!key || !/^[a-f0-9]{64}$/.test(key)) throw new Error();
    const file = map === null ? 'index.html' : map + '.webp';
    const data = await readFile(
      process.cwd() + '/assets/private/city-v2/' + file + '.enc',
    );
    const cipher = createDecipheriv(
      'aes-256-gcm',
      Buffer.from(key, 'hex'),
      data.subarray(0, 12),
    );
    cipher.setAuthTag(data.subarray(-16));
    const body = gunzipSync(
      Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()]),
    );
    if (map !== null) {
      headers.set('Content-Type', 'image/webp');
      return new Response(new Uint8Array(body), { headers });
    }
    const account = createHash('sha256').update(actor).digest('hex');
    headers.set('Content-Type', 'text/html; charset=utf-8');
    return new Response(body.toString().replace('__ACCOUNT__', account), {
      headers,
    });
  } catch {
    return new Response('Preview unavailable', { status: 503, headers });
  }
}
