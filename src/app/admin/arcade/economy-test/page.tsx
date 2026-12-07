import { notFound } from 'next/navigation';
import Link from 'next/link';
import { arcadeAdminAccess } from '@/server/arcade-bridge';
import { ArcadeEconomyTest } from '@/components/arcade-economy-test';

export const dynamic = 'force-dynamic';

export default async function Page() {
  if (!(await arcadeAdminAccess())) notFound();
  return (
    <>
      <section className="page-heading">
        <p className="eyebrow">OWNER OPERATIONS</p>
        <h1>Admin economy test</h1>
        <p>
          A one-time manual 10 CHARM transfer and return between approved DRIP
          accounts. Not a game wallet, reward or exchange.
        </p>
        <Link href="/admin/arcade">Back to Arcade diagnostics</Link>
      </section>
      <ArcadeEconomyTest />
    </>
  );
}
