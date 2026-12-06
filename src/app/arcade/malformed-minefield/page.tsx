import { redirect } from 'next/navigation';
import { requireArcade } from '@/server/arcade-page';

export default async function LegacyMinefieldPage({
  searchParams,
}: {
  searchParams: Promise<{ practice?: string }>;
}) {
  await requireArcade();
  const practice = (await searchParams).practice === '1';
  redirect('/arcade/squig-portal-hunt' + (practice ? '?practice=1' : ''));
}
