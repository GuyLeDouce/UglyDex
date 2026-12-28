import type { Metadata } from 'next';
import { recognitionOwner } from '@/server/recognition-access';
import OwnerLogin from './owner-login';
import Manager from '../admin/recognition/manager';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Recognition cards · UglyDex',
  robots: { index: false, follow: false },
};

export default async function RecognitionOwnerPage() {
  const access = await recognitionOwner();
  if (!access) return <OwnerLogin />;
  return <Manager access={access} />;
}
