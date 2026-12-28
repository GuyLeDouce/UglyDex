import { notFound } from 'next/navigation';
import { adminActor } from '@/server/admin';
import Manager from './manager';

export const dynamic = 'force-dynamic';
export default async function RecognitionPage() {
  if (!(await adminActor())) notFound();
  return <Manager />;
}
