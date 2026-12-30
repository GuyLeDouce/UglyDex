import { notFound } from 'next/navigation';
import { marketOpen } from '@/domain/market-launch';
import Store from '../admin/marketplace/store';
export const dynamic = 'force-dynamic';
export default function Marketplace() {
  if (!marketOpen()) notFound();
  return <Store storefront />;
}
