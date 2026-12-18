import { profileImage } from '@/domain/sharing';
import type { Metadata } from 'next';
import { publicSetCollector } from '@/server/dex';
import { publicGuide } from '@/server/public-exhibition';
import { absoluteUrl } from '@/server/sharing';
export async function publicCollectorMetadata(slug: string): Promise<Metadata> {
  try {
    const c = await publicSetCollector(slug);
    if (!c)
      return { title: 'UglyDex', robots: { index: false, follow: false } };
    const d = await publicGuide(c.id);
    const title = c.displayName + ' · Squigs Reloaded | UglyDex';
    const description =
      d?.status === 'ready'
        ? c.displayName +
          ' · ' +
          d.score.overall.toFixed(1) +
          '% Field Guide mastery · ' +
          d.traits +
          ' traits discovered. Explore this Squigs collection and its history.'
        : 'Explore ' +
          c.displayName +
          '’s Squigs collection, Collector Card and Field Guide history.';
    const url = absoluteUrl('/collector/' + c.slug);
    const image = absoluteUrl(profileImage(c.slug, c.unclaimed));
    return {
      title,
      description,
      alternates: { canonical: url },
      openGraph: {
        title,
        description,
        url,
        type: 'profile',
        images: [
          {
            url: image,
            width: 1200,
            height: 630,
            alt: c.displayName + '’s UglyDex collector showcase',
          },
        ],
      },
      twitter: {
        card: 'summary_large_image',
        title,
        description,
        images: [image],
      },
    };
  } catch {
    return { title: 'UglyDex', robots: { index: false, follow: false } };
  }
}
