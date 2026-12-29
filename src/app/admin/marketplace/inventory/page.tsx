import { notFound } from 'next/navigation';
import { claimPortalActor } from '@/server/claim-portal';
import Inventory from './inventory';
export const dynamic = 'force-dynamic';
export default async function Page() {
  const actor = await claimPortalActor();
  if (!actor?.admin || !actor.discordTrackingConsent) notFound();
  return <Inventory />;
}
