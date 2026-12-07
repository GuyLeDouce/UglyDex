import 'server-only';
import { notFound } from 'next/navigation';
import { arcadeAccess } from './arcade-bridge';
export async function requireArcade() {
  const access = await arcadeAccess().catch(() => null);
  if (!access) notFound();
  return access;
}
