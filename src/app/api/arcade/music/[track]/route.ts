import { createDecipheriv } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { arcadeTracks } from '@/domain/arcade-soundtrack';
import { arcadeApiGuard, arcadeJson } from '@/server/arcade-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ track: string }> },
) {
  const access = await arcadeApiGuard(request, false);
  if (access instanceof Response) return access;
  const { track } = await params;
  if (!arcadeTracks.some(({ id }) => id === track))
    return arcadeJson({ error: 'Not found' }, 404);

  const key = process.env.ARCADE_SOUNDTRACK_KEY;
  if (!key || !/^[a-f0-9]{64}$/i.test(key))
    return arcadeJson({ error: 'Soundtrack unavailable' }, 503);

  let audio: Uint8Array<ArrayBuffer>;
  try {
    const packed = await readFile(
      join(process.cwd(), 'assets/arcade/music', track + '.enc'),
    );
    const decipher = createDecipheriv(
      'aes-256-gcm',
      Buffer.from(key, 'hex'),
      packed.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from(track));
    decipher.setAuthTag(packed.subarray(12, 28));
    audio = new Uint8Array(
      Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]),
    );
  } catch {
    return arcadeJson({ error: 'Soundtrack unavailable' }, 503);
  }

  const headers = new Headers({
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, no-store',
    'Content-Type': 'audio/mp4',
    Vary: 'Cookie',
  });
  const range = request.headers.get('range');
  if (!range) {
    headers.set('Content-Length', String(audio.length));
    return new Response(audio, { headers });
  }
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(range) ?? [];
  const from = first ? Number(first) : Math.max(0, audio.length - Number(last));
  const to =
    first && last ? Math.min(Number(last), audio.length - 1) : audio.length - 1;
  if ((!first && !last) || !(from <= to) || from >= audio.length) {
    headers.set('Content-Range', `bytes */${audio.length}`);
    return new Response(null, { status: 416, headers });
  }
  headers.set('Content-Range', `bytes ${from}-${to}/${audio.length}`);
  headers.set('Content-Length', String(to - from + 1));
  return new Response(audio.subarray(from, to + 1), { status: 206, headers });
}
