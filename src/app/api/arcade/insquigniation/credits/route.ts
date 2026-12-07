import { arcadeCanUseRealCredits } from '@/server/arcade-bridge';
import { quizCreditCommand } from '@/domain/insquigniation-credits';
import { arcadeApiGuard, arcadeJson } from '@/server/arcade-http';
import {
  applyQuizCredits,
  applyQuizPractice,
  quizCreditsView,
  quizPracticeView,
} from '@/server/insquigniation-credits';
import { MawPilotError } from '@/server/arcade-maw-pilot';
import { jsonBody } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const access = await arcadeApiGuard(request, false);
  if (access instanceof Response) return access;
  try {
    const practice =
      new URL(request.url).searchParams.get('mode') === 'practice';
    if (!arcadeCanUseRealCredits(access) && !practice)
      return arcadeJson({ error: 'Not found' }, 404);
    const view = practice
      ? await quizPracticeView(access)
      : await quizCreditsView(access);
    return view
      ? arcadeJson(view)
      : arcadeJson({ error: 'Real Credits quiz unavailable.' }, 404);
  } catch {
    return arcadeJson({ error: 'Could not load the quiz round.' }, 503);
  }
}

export async function POST(request: Request) {
  const access = await arcadeApiGuard(request, true);
  if (access instanceof Response) return access;
  let input;
  try {
    input = quizCreditCommand.parse(await jsonBody(request, 768));
  } catch {
    return arcadeJson({ error: 'Invalid quiz action.' }, 400);
  }
  try {
    const practice =
      new URL(request.url).searchParams.get('mode') === 'practice';
    if (!arcadeCanUseRealCredits(access) && !practice)
      return arcadeJson({ error: 'Not found' }, 404);
    return arcadeJson(
      practice
        ? await applyQuizPractice(access, input)
        : await applyQuizCredits(access, input),
    );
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
    return arcadeJson(
      {
        error:
          'Could not confirm the quiz action. Check the current round before trying again.',
      },
      503,
    );
  }
}
