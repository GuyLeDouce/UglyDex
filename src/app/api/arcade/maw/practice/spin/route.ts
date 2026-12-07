import { arcadeApiGuard, arcadeJson } from '@/server/arcade-http';
import { callArcade } from '@/server/arcade-bridge';
import { parsePracticeSpin } from '@/domain/arcade-contract';
import { jsonBody } from '@/server/http';
export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  const access = await arcadeApiGuard(request, true, 'owner');
  if (access instanceof Response) return access;
  let input;
  try {
    input = parsePracticeSpin(await jsonBody(request, 2048));
  } catch {
    input = null;
  }
  if (!input) return arcadeJson({ error: 'Invalid request' }, 400);
  const r = await callArcade(access, 'mawPracticeSpin', input);
  return r.ok
    ? arcadeJson(r.data)
    : arcadeJson({ error: 'Practice unavailable', reason: r.reason }, r.status);
}
