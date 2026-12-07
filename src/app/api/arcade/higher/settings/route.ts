import { higherSettings } from '@/domain/arcade-higher';
import { saveHigherSettings } from '@/server/arcade-higher';
import { arcadeApiGuard, arcadeJson } from '@/server/arcade-http';
import { jsonBody } from '@/server/http';

export async function POST(request: Request) {
  const access = await arcadeApiGuard(request, true, 'owner');
  if (access instanceof Response) return access;
  const input = higherSettings.safeParse(
    await jsonBody(request, 2048).catch(() => null),
  );
  if (!input.success)
    return arcadeJson({ error: input.error.issues[0]?.message }, 400);
  try {
    await saveHigherSettings(access, input.data);
    return arcadeJson({ saved: true });
  } catch {
    return arcadeJson(
      { error: 'Settings could not be confirmed. Reload to check.' },
      503,
    );
  }
}
