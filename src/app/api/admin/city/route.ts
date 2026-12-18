import { NextResponse } from 'next/server';
import { adminActor } from '@/server/admin';
import { requireOrigin, requestAuthOrigin } from '@/server/auth';
import { cityCookie } from '@/server/city';
export async function POST(request: Request) {
  try {
    requireOrigin(request);
  } catch {
    return new Response(null, { status: 403 });
  }
  if (!(await adminActor())) return new Response(null, { status: 404 });
  const mode = (await request.formData()).get('mode');
  if (mode !== 'on' && mode !== 'off')
    return new Response(null, { status: 400 });
  const response = NextResponse.redirect(
    new URL('/', requestAuthOrigin(request)),
    303,
  );
  response.cookies.set(cityCookie, 'classic', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: mode === 'off' ? 28800 : 0,
  });
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
