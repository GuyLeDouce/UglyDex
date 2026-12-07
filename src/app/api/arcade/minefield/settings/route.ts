import { minefieldSettingsInput } from '@/domain/arcade-minefield';
import { arcadeApiGuard, arcadeJson } from '@/server/arcade-http';
import { saveMinefieldSettings } from '@/server/arcade-minefield';
import { jsonBody } from '@/server/http';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const access = await arcadeApiGuard(request, true, 'owner');
  if (access instanceof Response) return access;
  let input;
  try {
    input = minefieldSettingsInput.safeParse(await jsonBody(request, 2048));
  } catch {
    return arcadeJson({ error: 'Invalid settings.' }, 400);
  }
  if (!input.success)
    return arcadeJson(
      { error: input.error.issues[0]?.message ?? 'Invalid settings.' },
      400,
    );
  try {
    return arcadeJson(await saveMinefieldSettings(access, input.data));
  } catch {
    return arcadeJson(
      { error: 'Settings could not be confirmed. Refresh to check them.' },
      503,
    );
  }
}
