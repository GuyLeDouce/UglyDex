import { ZodError } from 'zod';
import { adminActor } from '@/server/admin';
import { recognitionOwner } from '@/server/recognition-access';
import { requireOrigin, rateLimit } from '@/server/auth';
import { jsonBody } from '@/server/http';
import { recognitionSnapshot } from '@/server/recognition-snapshot';

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };

export async function POST(request: Request) {
  try {
    const actor =
      (await adminActor()) ??
      ((await recognitionOwner()) ? 'recognition-owner' : null);
    if (!actor)
      return Response.json({ error: 'Not found.' }, { status: 404, headers });
    requireOrigin(request);
    await rateLimit('admin-recognition-snapshot', actor, 5);
    const snapshot = await recognitionSnapshot(await jsonBody(request, 1024));
    return Response.json(snapshot, { headers });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    const failure = (status: number, message: string) =>
      Response.json({ error: message }, { status, headers });
    if (code === 'ORIGIN_REJECTED')
      return failure(403, 'Request origin rejected.');
    if (code === 'RATE_LIMITED')
      return failure(429, 'Too many requests. Please wait and retry.');
    if (code === 'NOT_FINALIZED')
      return failure(
        409,
        'Ethereum has not finalized this block or cutoff yet. Please retry later.',
      );
    if (
      error instanceof ZodError ||
      error instanceof SyntaxError ||
      ['INVALID_BODY', 'BODY_TOO_LARGE'].includes(code)
    )
      return failure(
        400,
        'Enter a valid cutoff in Unix seconds or a finalized block number.',
      );
    return failure(
      503,
      'Unable to verify or save the full snapshot. Check the Ethereum RPC and snapshot storage before retrying.',
    );
  }
}
