import { Connect } from '@/components/connect';
import Link from 'next/link';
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
    const state = await onboardingState(session.collectorId);
    if (
      session.authMethod === 'DISCORD_OAUTH' &&
      state.discordVerified &&
      !state.walletVerified
    )
      return (
        <section className="connect-layout">
          <div className="connect-panel">
            <p className="eyebrow">DISCORD CONNECTED · UGLY ARCADE</p>
            <h1>Link your wallet</h1>
            <p>
              Own a Squig? Connect your Ethereum wallet to bring your collection
              into UglyDex. Sign a message to verify ownership. No gas fees.
            </p>
            <Connect showDiscord={false} />
            <p>
              Wallet optional. You can already save Practice scores and compete
              with your Discord login.
            </p>
            <div className="actions">
              <Link href="/arcade" className="button">
                Play Ugly Arcade →
              </Link>
              <Link href="/arcade/leaderboards?practice=1">
                Weekly standings
              </Link>
            </div>
          </div>
          <Link
            href="/arcade"
            className="connect-art"
            aria-label="Play Ugly Arcade"
            style={{
              background: "url('/arcade/lobby/entrance.webp') 72% center/cover",
            }}
          >
            <span className="connect-art-label">UGLY ARCADE · PLAY NOW</span>
          </Link>
        </section>
      );
    if (state.step !== 'COMPLETE') redirect('/onboarding');
    return <CollectorHome id={session.collectorId} />;
  }
  return <VisitorHome />;
}
