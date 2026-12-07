import { arcadeCanUseRealCredits } from '@/server/arcade-bridge';
import { higherCommand, higherMode } from '@/domain/arcade-higher';
import { applyHigher, higherView } from '@/server/arcade-higher';
import { arcadeApiGuard, arcadeJson } from '@/server/arcade-http';
import { MawPilotError } from '@/server/arcade-treasury';
import { db } from '@/server/db';
import { jsonBody } from '@/server/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const access = await arcadeApiGuard(request, false);
  if (access instanceof Response) return access;
  const mode = higherMode.safeParse(
    new URL(request.url).searchParams.get('mode') ?? 'practice',
  );
  if (!mode.success) return arcadeJson({ error: 'Invalid mode.' }, 400);
  if (!arcadeCanUseRealCredits(access) && mode.data !== 'practice')
    return arcadeJson({ error: 'Not found' }, 404);
  try {
    return arcadeJson(await higherView(access, mode.data));
  } catch {
    return arcadeJson(
      { error: 'Higher or Uglier is temporarily unavailable.' },
      503,
    );
  }
}

export async function POST(request: Request) {
  const access = await arcadeApiGuard(request, true);
  if (access instanceof Response) return access;
  let action;
  try {
    action = higherCommand.parse(await jsonBody(request, 768));
  } catch {
    return arcadeJson({ error: 'Invalid prediction request.' }, 400);
  }
  try {
    return arcadeJson(await applyHigher(access, action));
  } catch (error) {
    if (error instanceof MawPilotError)
      return arcadeJson({ error: error.message }, error.status);
    if (error instanceof Error && error.message === 'DRIP_BUDGET_WAIT')
      return arcadeJson(
        { error: 'The treasury check is rate-limited. Try again shortly.' },
        429,
      );
    await db()
      .operationalAudit.create({
        data: {
          actor: 'collector:' + access.collectorId,
          subject: 'higher-or-uglier',
          action: 'ARCADE_HIGHER_ACTION_UNAVAILABLE',
          detail: { roundId: action.id, operation: action.action },
        },
      })
      .catch(() => undefined);
    return arcadeJson(
      { error: 'The action could not be confirmed. Check your saved round.' },
      503,
    );
  }
}
