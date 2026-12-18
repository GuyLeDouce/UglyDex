import { VisitorHome } from '@/components/visitor-home';
import type { Metadata } from 'next';
import { officialOrigin } from '@/domain/production-domains';
import { redirect } from 'next/navigation';
import { onboardingState } from '@/server/onboarding';
import { CollectorHome } from '@/components/collector-home';
import { currentSession } from '@/server/auth';
export const dynamic = 'force-dynamic';
const shareImage = {
  url: officialOrigin + '/brand/uglydex-home-share.jpg',
  width: 1200,
  height: 630,
  type: 'image/jpeg',
  alt: 'UglyDex.com — Every Squig has a story. A three-eyed Squig wears a green UGLY cap.',
};
const title = 'UglyDex — Squigs Holder Zone';
const description =
  'A living field guide to Squigs Reloaded. Every Squig has a story.';
export const metadata: Metadata = {
  openGraph: {
    type: 'website',
    url: officialOrigin + '/',
    title,
    description,
    images: [shareImage],
  },
  twitter: {
    card: 'summary_large_image',
    title,
    description,
    images: [shareImage],
  },
};
export default async function Home() {
  const session = await currentSession();
  if (session) {
    if ((await onboardingState(session.collectorId)).step !== 'COMPLETE')
      redirect('/onboarding');
    return <CollectorHome id={session.collectorId} />;
  }
  return <VisitorHome />;
}
