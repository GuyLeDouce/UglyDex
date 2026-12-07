import { arcadeApiGuard, arcadeJson } from '@/server/arcade-http';
import { economyTestCommand } from '@/domain/arcade-economy-test';
import { economyTestView, runEconomyTest } from '@/server/arcade-economy-test';
import { rateLimit } from '@/server/auth';
import { jsonBody } from '@/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const safeCodes = new Set([
  'OWNER_SESSION_REQUIRED',
  'CONSENT_REQUIRED',
  'ALIGNMENT_REQUIRED',
  'VERIFIED_DRIP_MEMBER_REQUIRED',
  'DISTINCT_TEST_RECIPIENT_REQUIRED',
  'MEMBER_LOOKUP_AMBIGUOUS',
  'EXACT_BALANCES_REQUIRED',
  'IDENTITY_CHANGED',
  'TEST_STATE_BLOCKED',
  'DASHBOARD_REVIEW_BLOCKED',
  'INSUFFICIENT_TEST_BALANCE',
  'BALANCE_RECONCILIATION_REQUIRED',
  'TEST_DISABLED',
  'QUOTE_REQUIRED',
  'QUOTE_INVALID_OR_ALREADY_USED',
  'DRIP_BUDGET_WAIT',
  'TRANSFER_OUTCOME_REVIEW_REQUIRED',
]);

export async function GET(request: Request) {
  const access = await arcadeApiGuard(request, false, 'owner');
  if (access instanceof Response) return access;
  try {
    return arcadeJson(await economyTestView(access));
  } catch {
    return arcadeJson({ error: 'DIAGNOSTIC_UNAVAILABLE' }, 503);
  }
}

export async function POST(request: Request) {
  const access = await arcadeApiGuard(request, true, 'owner');
  if (access instanceof Response) return access;
  let raw: unknown;
  try {
    raw = await jsonBody(request, 512);
    await rateLimit('arcade-economy-test', access.collectorId, 4);
  } catch {
    return arcadeJson({ error: 'REQUEST_LIMIT_OR_INVALID' }, 400);
  }
  const parsed = economyTestCommand.safeParse(raw);
  if (!parsed.success) return arcadeJson({ error: 'INVALID_REQUEST' }, 400);
  try {
    return arcadeJson(await runEconomyTest(access, parsed.data));
  } catch (error) {
    const code =
      error instanceof Error && safeCodes.has(error.message)
        ? error.message
        : 'DIAGNOSTIC_UNAVAILABLE';
    return arcadeJson({ error: code }, 409);
  }
}
