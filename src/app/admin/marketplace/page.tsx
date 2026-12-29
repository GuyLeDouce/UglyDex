import Link from 'next/link';
import { notFound } from 'next/navigation';
import { claimPortalActor } from '@/server/claim-portal';
import Store from './store';
export const dynamic = 'force-dynamic';
export default async function Marketplace() {
  const owner = await claimPortalActor();
  if (!owner?.admin) notFound();
  if (!owner.discordTrackingConsent)
    return (
      <p>Enable Discord tracking in your account to use the marketplace.</p>
    );
  return (
    <>
      <Link href="/admin/marketplace/inventory" prefetch={false}>
        Manage wallet inventory →
      </Link>{' '}
      ·{' '}
      <Link href="/admin/marketplace/values" prefetch={false}>
        Trait valuation preview →
      </Link>
      <Store />
    </>
  );
}
