import { redirect } from 'next/navigation';

export default async function LegacyMinefieldPage({
  searchParams,
}: {
  searchParams: Promise<{ practice?: string }>;
}) {
  const practice = (await searchParams).practice === '1';
  redirect('/arcade/squig-portal-hunt' + (practice ? '?practice=1' : ''));
}
