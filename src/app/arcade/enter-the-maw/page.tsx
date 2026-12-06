import '../arcade.css';
import { redirect } from 'next/navigation';
import { requireArcade } from '@/server/arcade-page';
import { MawCabinet } from '@/components/maw-cabinet';

export const dynamic = 'force-dynamic';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    rehearsal?: string;
    nudge?: string;
    cascade?: string;
  }>;
}) {
  await requireArcade();
  const { rehearsal, nudge, cascade } = await searchParams;
  if ([rehearsal, nudge, cascade].some((value) => value === '1')) {
    redirect('/arcade/enter-the-maw');
  }
  return <MawCabinet />;
}
