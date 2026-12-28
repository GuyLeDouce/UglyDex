import { z } from 'zod';
import { authGuard, requestAuthOrigin } from '@/server/auth';
import { authError, jsonBody } from '@/server/http';
import {
  recognitionChallenge,
  verifyRecognition,
  endRecognitionAccess,
} from '@/server/recognition-access';

const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('challenge'),
    address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
  }),
  z.strictObject({
    action: z.literal('verify'),
    signature: z.string().regex(/^0x[a-fA-F0-9]{130}$/),
  }),
  z.strictObject({ action: z.literal('logout') }),
]);

export async function POST(request: Request) {
  try {
    await authGuard(request);
    const body = command.parse(await jsonBody(request, 1024));
    const origin = requestAuthOrigin(request);
    const headers = {
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    };
    if (body.action === 'challenge')
      return Response.json(await recognitionChallenge(body.address, origin), {
        headers,
      });
    if (body.action === 'verify')
      await verifyRecognition(body.signature as `0x${string}`, origin);
    else await endRecognitionAccess();
    return Response.json({ ok: true }, { headers });
  } catch (error) {
    return authError(error);
  }
}
