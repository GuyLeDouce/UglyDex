import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { adminActor } from './admin';
export const cityCookie = 'uglydex_city_preview';
export const cityEnabled = cache(async () => {
  if ((await cookies()).get(cityCookie)?.value !== 'classic') return true;
  return !(await adminActor());
});
