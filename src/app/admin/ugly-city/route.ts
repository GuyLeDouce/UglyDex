import { createDecipheriv } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { adminActor } from '@/server/admin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const headers = new Headers({
    'Cache-Control': 'private, no-store, max-age=0',
    'Content-Type': 'text/html; charset=utf-8',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'X-Frame-Options': 'DENY',
    'Vary': 'Origin, Cookie',
  });
  const origin = request.headers.get('origin');
  if (request.headers.get('host') !== 'uglydex.com' ||
      (origin && !['https://play.uglydex.com', 'https://uglydex.com'].includes(origin))) {
    return new Response(null, { status: 403, headers });
  }
  if (origin === 'https://play.uglydex.com') {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Credentials', 'true');
  }
  if (!(await adminActor())) {
    return new Response('<meta name="viewport" content="width=device-width,initial-scale=1"><body style="background:#14112a;color:white;font:18px system-ui;padding:10%"><h1>Admin access required</h1><p>Sign in to UglyDex with your admin Discord account, then reopen this page.</p><a style="color:cyan" href="https://uglydex.com/connect">Open UglyDex</a></body>', { status: 403, headers });
  }
  try {
    const key = process.env.CITY_PREVIEW_KEY_05;
    if (!key || !/^[a-f0-9]{64}$/.test(key)) throw new Error();
    const data = await readFile(process.cwd() + '/assets/private/city.enc');
    const decrypt = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), data.subarray(0, 12));
    decrypt.setAuthTag(data.subarray(-16));
    const html = gunzipSync(Buffer.concat([decrypt.update(data.subarray(12, -16)), decrypt.final()]));
    headers.set('X-City-Preview', '05');
    headers.set('Access-Control-Expose-Headers', 'X-City-Preview');
    return new Response(html.toString('utf8'), { headers });
  } catch {
    return new Response('Preview unavailable', { status: 503, headers });
  }
}
