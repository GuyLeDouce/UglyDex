import { cityPreview } from '@/server/city';
import Link from 'next/link';
export default async function City() {
  const active = await cityPreview();
  return (
    <section
      className="page-heading"
      style={{
        background:
          'linear-gradient(90deg,#0b091bf5,#10092595 65%,transparent),url(/arcade/city.webp) center/cover',
        padding: 'clamp(20px,5vw,80px)',
        borderRadius: 24,
      }}
    >
      <p className="eyebrow">UGLY LABS / ADMIN PREVIEW</p>
      <h1>Ugly City</h1>
      <p>
        Explore UglyDex 2.0 with your live collection. Only this admin browser
        sees the preview. Claims, trades and account changes are real.
      </p>
      <form method="post" action="/api/admin/city">
        <button
          className="button primary"
          name="mode"
          value={active ? 'off' : 'on'}
        >
          {active ? 'Exit preview' : 'Enter Ugly City →'}
        </button>
      </form>
      {active && (
        <nav className="anchor-nav">
          <Link href="/">Headquarters</Link>
          <Link href="/admin/city/arrival">Visitor landing</Link>
          <Link href="/admin/headquarters?view=first">One Squig</Link>
          <Link href="/admin/portal">Portal Exchange</Link>
        </nav>
      )}
    </section>
  );
}
