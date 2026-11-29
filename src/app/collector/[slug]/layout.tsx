import './exhibition.css';
import { notFound } from 'next/navigation';
import { CollectorNav } from '@/components/collector-nav';
import { publicSetCollector } from '@/server/dex';
import { UnclaimedHolderNotice } from '@/components/unclaimed-holder';
export default async function Layout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  let collector = null;
  try {
    collector = await publicSetCollector(slug);
  } catch {
    return (
      <section className="empty-state">
        <h1>Profile temporarily unavailable.</h1>
        <p>Please try again shortly.</p>
      </section>
    );
  }
  if (!collector) notFound();
  return (
    <>
      <CollectorNav slug={collector.slug} />
      {collector.unclaimed && <UnclaimedHolderNotice />}
      {children}
    </>
  );
}
