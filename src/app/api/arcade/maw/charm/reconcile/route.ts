import { z } from 'zod';
import { arcadeApiGuard, arcadeJson } from '@/server/arcade-http';
import { jsonBody } from '@/server/http';
import { MawPilotError, reconcileMawDeposit } from '@/server/arcade-maw-pilot';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const confirmation = z.strictObject({
  confirmation: z.literal('APPLY 10 CHARM'),
});

export async function POST(request: Request) {
  const access = await arcadeApiGuard(request, true, 'owner');
  if (access instanceof Response) return access;
  try {
    confirmation.parse(await jsonBody(request, 128));
  } catch {
    return arcadeJson({ error: 'Deposit confirmation required.' }, 400);
  }
  try {
    return arcadeJson(await reconcileMawDeposit(access));
  } catch (error) {
    if (error instanceof MawPilotError)
      return arcadeJson({ error: error.message }, error.status);
    return arcadeJson(
      { error: 'Deposit verification is unavailable. Try again later.' },
      503,
    );
  }
}
