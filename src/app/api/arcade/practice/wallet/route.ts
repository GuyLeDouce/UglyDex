import { arcadeApiGuard, arcadeJson } from '@/server/arcade-http';
import { jsonBody } from '@/server/http';
import { practiceOperation } from '@/domain/arcade-practice-ledger';
import {
  applyPracticeOperation,
  PracticeLedgerError,
  practiceWalletView,
  persistentPracticeEnabled,
} from '@/server/arcade-practice-ledger';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const access = await arcadeApiGuard(request, false);
  if (access instanceof Response) return access;
  try {
    return arcadeJson(await practiceWalletView(access));
  } catch {
    return arcadeJson({ error: 'Practice wallet unavailable.' }, 503);
  }
}

export async function POST(request: Request) {
  const access = await arcadeApiGuard(request, true);
  if (access instanceof Response) return access;
  if (!persistentPracticeEnabled())
    return arcadeJson({ error: 'Persistent practice is disabled.' }, 503);
  let raw: unknown;
  try {
    raw = await jsonBody(request, 1024);
  } catch {
    return arcadeJson({ error: 'Invalid request.' }, 400);
  }
  const parsed = practiceOperation.safeParse(raw);
  if (!parsed.success || parsed.data.kind === 'FUND')
    return arcadeJson({ error: 'Invalid practice operation.' }, 400);
  try {
    return arcadeJson(await applyPracticeOperation(access, parsed.data));
  } catch (error) {
    if (error instanceof PracticeLedgerError)
      return arcadeJson({ error: error.message }, error.status);
    return arcadeJson(
      { error: 'Practice operation unavailable. Refresh before retrying.' },
      503,
    );
  }
}
