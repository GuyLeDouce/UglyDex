import Link from 'next/link';
export function CollectorNav({ slug }: { slug: string }) {
  return (
    <nav className="anchor-nav" aria-label="Collector navigation">
      {[
        ['', 'Overview'],
        ['/collection', 'Collection'],
        ['/discoveries', 'Discoveries'],
        ['/sets', 'Sets'],
        ['/achievements', 'Achievements'],
        ['/activity', 'Activity'],
        ['/creations', 'Creations'],
      ].map(([path, label]) => (
        <Link key={path} href={'/collector/' + slug + path}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
