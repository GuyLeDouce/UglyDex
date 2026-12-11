import { after } from 'next/server';
import { mawExchangeCommand } from '@/domain/arcade-maw-exchange';
import { arcadeApiGuard, arcadeJson } from '@/server/arcade-http';
import {
  advanceMawExchange,
  applyMawExchange,
  mawExchangeView,
} from '@/server/arcade-maw-exchange';
import { MawPilotError } from '@/server/arcade-maw-pilot';
import { jsonBody } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 120;

export async function GET(request: Request) {
  const access = await arcadeApiGuard(request, false, 'exchange');
  if (access instanceof Response) return access;
  try {
    const view = await mawExchangeView(
      access,
      new URL(request.url).searchParams.get('balance') === '1',
    );
    if (view?.pending && view.pending.status !== 'REVIEW')
      after(() => advanceMawExchange(access));
    return view
      ? arcadeJson(view)
      : arcadeJson({ error: 'CHARM exchange unavailable.' }, 404);
  } catch (error) {
    if (error instanceof MawPilotError)
      return arcadeJson({ error: error.message }, error.status);
    if (error instanceof Error && error.message === 'DRIP_BUDGET_WAIT')
      return arcadeJson(
        { error: 'DRIP is busy. Check your balance again in a few seconds.' },
        429,
      );
    return arcadeJson({ error: 'Wallet could not be loaded.' }, 503);
  }
}

export async function POST(request: Request) {
  const access = await arcadeApiGuard(request, true, 'exchange');
  if (access instanceof Response) return access;
  let input;
  try {
    input = mawExchangeCommand.parse(await jsonBody(request, 512));
  } catch {
    return arcadeJson({ error: 'Invalid CHARM exchange request.' }, 400);
  }
  try {
    const result = await applyMawExchange(access, input);
    if (input.action === 'start') after(() => advanceMawExchange(access));
    return arcadeJson(result);
  } catch (error) {
    if (error instanceof MawPilotError)
      return arcadeJson({ error: error.message }, error.status);
    if (error instanceof Error && error.message === 'DRIP_BUDGET_WAIT')
      return arcadeJson(
        { error: 'DRIP is busy. Wait a few seconds and try again.' },
        429,
      );
    return arcadeJson(
      {
        error:
          'Exchange confirmation is unavailable. Check the wallet before trying again.',
      },
      503,
    );
  }
}
