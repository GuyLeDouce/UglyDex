import { arcadeCanUseRealCredits } from '@/server/arcade-bridge';
import { arcadeApiGuard, arcadeJson } from '@/server/arcade-http';
import { jsonBody } from '@/server/http';
import { mawPilotRoundInput } from '@/domain/arcade-maw-pilot';
import {
  MawPilotError,
  mawPilotView,
  settleMawPilotRound,
} from '@/server/arcade-maw-pilot';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const access = await arcadeApiGuard(request, false);
  if (access instanceof Response) return access;
  if (!arcadeCanUseRealCredits(access))
    return arcadeJson({ error: 'Not found' }, 404);
  try {
    const wallet = await mawPilotView(access);
    return wallet
      ? arcadeJson(wallet)
      : arcadeJson({ error: 'Real Credits are unavailable.' }, 404);
  } catch {
    return arcadeJson({ error: 'Real Credits are unavailable.' }, 503);
  }
}

export async function POST(request: Request) {
  const access = await arcadeApiGuard(request, true);
  if (access instanceof Response) return access;
  if (!arcadeCanUseRealCredits(access))
    return arcadeJson({ error: 'Not found' }, 404);
  let input;
  try {
    input = mawPilotRoundInput.parse(await jsonBody(request, 512));
  } catch {
    return arcadeJson({ error: 'Invalid round request.' }, 400);
  }
  try {
    return arcadeJson(await settleMawPilotRound(access, input));
  } catch (error) {
    if (error instanceof MawPilotError)
      return arcadeJson({ error: error.message }, error.status);
    if (error instanceof Error && error.message === 'DRIP_BUDGET_WAIT')
      return arcadeJson(
        {
          error:
            'DRIP is verifying reserve coverage. Try again in a few seconds.',
        },
        429,
      );
    return arcadeJson({ error: 'Round confirmation unavailable.' }, 503);
  }
}
