import 'server-only';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { arcadeAccess } from './arcade-bridge';
export const arcadePlayer = cache(async () => arcadeAccess().catch(() => null));
export async function requireArcade() {
  const access = await arcadePlayer();
  if (!access) notFound();
  return access;
}
