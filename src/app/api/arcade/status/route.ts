import { arcadeApiGuard, arcadeJson } from '@/server/arcade-http';
import { callArcade } from '@/server/arcade-bridge';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  const access = await arcadeApiGuard(request, false, 'owner');
  if (access instanceof Response) return access;
  const r = await callArcade(access, 'status');
  return r.ok
    ? arcadeJson({ available: true, service: r.data })
    : arcadeJson({ available: false, reason: r.reason }, r.status);
}
