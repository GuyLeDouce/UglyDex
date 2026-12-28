import { cookies } from 'next/headers';
import {
  requestAuthOrigin,
  authGuard,
  authHash,
  sessionCookie,
} from '@/server/auth';
import { db } from '@/server/db';
import { authError } from '@/server/http';
import { endRecognitionAccess } from '@/server/recognition-access';
export async function POST(request: Request) {
  try {
    await authGuard(request);
    const jar = await cookies(),
      token = jar.get(sessionCookie)?.value;
    if (token)
      await db().authSession.deleteMany({
        where: { tokenHash: authHash(token) },
      });
    jar.delete(sessionCookie);
    jar.delete('uglydex_city_preview');
    await endRecognitionAccess();
    return Response.redirect(requestAuthOrigin(request), 303);
  } catch (error) {
    return authError(error);
  }
}
