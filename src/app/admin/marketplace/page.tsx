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
      <Store />
      <div className="stall-admin">
        <span>Admin preview</span>
        <Link href="/admin/marketplace/inventory" prefetch={false}>
          Inventory
        </Link>{' '}
        ·{' '}
        <Link href="/admin/marketplace/values" prefetch={false}>
          Trait values
        </Link>
      </div>
    </>
  );
}
