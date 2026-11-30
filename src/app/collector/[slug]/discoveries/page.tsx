import Link from 'next/link';
import { notFound } from 'next/navigation';
import { publicSetCollector } from '@/server/dex';
import { publicGuide } from '@/server/public-exhibition';
import { db } from '@/server/db';
import { COLLECTION_RULESET } from '@/domain/dex';
import { traitCatalog } from '@/domain/dex-catalog';
import { absoluteUrl } from '@/server/sharing';
import { publicCollectorMetadata } from '../metadata';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params,
    m = await publicCollectorMetadata(slug);
  const url = absoluteUrl('/collector/' + slug.toLowerCase() + '/discoveries');
  return {
    ...m,
    alternates: { canonical: url },
    openGraph: { ...m.openGraph, url },
  };
}
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const c = await publicSetCollector((await params).slug);
  if (!c) notFound();
  const d = await publicGuide(c.id);
  const categories = new Map<string, { total: number; found: number }>();
  if (d?.status === 'ready' && d.basis === 'personal') {
    const records = await db().$queryRaw<{ traitKey: string }[]>`
      SELECT d."traitKey"
      FROM "CollectorTraitDiscovery" d
      JOIN "Collector" c ON c.id = d."collectorId"
      WHERE d."collectorId" = ${c.id}::uuid
        AND d.ruleset = ${COLLECTION_RULESET} AND d."revokedAt" IS NULL
        AND c."isPublic" AND c."showWallets"
        AND c."collectionVisibility" = 'FULL' AND c."mergedIntoCollectorId" IS NULL
    `;
    if (records.length) {
      const keys = new Set(records.map((r) => r.traitKey));
      for (const t of traitCatalog) {
        const counts = categories.get(t.type) ?? { total: 0, found: 0 };
        counts.total++;
        if (keys.has(t.key)) counts.found++;
        categories.set(t.type, counts);
      }
    }
  }
  return (
    <section className="ex-discoveries">
      <p className="eyebrow">FIELD GUIDE DISCOVERIES</p>
      <h1>{c.displayName}’s discoveries</h1>
      {d?.status === 'ready' ? (
        <>
          <p>
            {d.traits} of {d.traitTotal} unique traits discovered across{' '}
            {d.discovered}{' '}
            {d.basis === 'wallet'
              ? 'tracked wallet Squigs'
              : 'historically discovered Squigs'}
            .
          </p>
          <progress
            max={d.traitTotal || 1}
            value={d.traits}
            aria-label="Trait discovery completion"
          />
          <dl>
            {[...categories].map(([category, s]) => (
              <div key={category}>
                <dt>{category}</dt>
                <dd>
                  {s.found} / {s.total}
                  <progress
                    aria-label={category}
                    max={s.total}
                    value={s.found}
                  />
                </dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <p>Discovery totals are being evaluated.</p>
      )}
      <Link href={'/collector/' + c.slug + '/sets'}>
        Explore completed sets →
      </Link>
    </section>
  );
}
