import { arcadeCanUseRealCredits } from '@/server/arcade-bridge';
import { minefieldCommand, minefieldMode } from '@/domain/arcade-minefield';
import { arcadeApiGuard, arcadeJson } from '@/server/arcade-http';
import { MawPilotError } from '@/server/arcade-maw-pilot';
import { applyMinefield, minefieldView } from '@/server/arcade-minefield';
import { db } from '@/server/db';
import { jsonBody } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const access = await arcadeApiGuard(request, false);
  if (access instanceof Response) return access;
  const mode = minefieldMode.safeParse(
    new URL(request.url).searchParams.get('mode') ?? 'real',
  );
  if (!mode.success) return arcadeJson({ error: 'Invalid mode.' }, 400);
  if (!arcadeCanUseRealCredits(access) && mode.data !== 'practice')
    return arcadeJson({ error: 'Not found' }, 404);
  try {
    return arcadeJson(await minefieldView(access, mode.data));
  } catch {
    return arcadeJson(
      { error: 'Portal Hunt is temporarily unavailable.' },
      503,
    );
  }
}

export async function POST(request: Request) {
  const access = await arcadeApiGuard(request, true);
  if (access instanceof Response) return access;
  let action;
  try {
    action = minefieldCommand.parse(await jsonBody(request, 768));
  } catch {
    return arcadeJson({ error: 'Invalid Portal Hunt action.' }, 400);
  }
  try {
    return arcadeJson(await applyMinefield(access, action));
  } catch (error) {
    if (error instanceof MawPilotError)
      return arcadeJson({ error: error.message }, error.status);
    if (error instanceof Error && error.message === 'DRIP_BUDGET_WAIT')
      return arcadeJson(
        {
          error:
            'DRIP is verifying the reserve. Check the round before trying again.',
        },
        429,
      );
    await db()
      .operationalAudit.create({
        data: {
          actor: 'collector:' + access.collectorId,
          subject: 'minefield',
          action: 'ARCADE_MINEFIELD_ACTION_UNAVAILABLE',
          detail: { roundId: action.id, operation: action.action },
        },
      })
      .catch(() => undefined);
    return arcadeJson(
      {
        error:
          'Could not confirm this action. Reconnect to check your saved round.',
      },
      503,
    );
  }
}
