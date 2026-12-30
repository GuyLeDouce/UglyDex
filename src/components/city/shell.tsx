'use client';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import './city.css';

const districts = [
  ['/connect', 'Sign in', 'arrival'],
  ['/onboarding', 'Welcome', 'arrival'],
  ['/privacy', 'Privacy', 'info'],
  ['/terms', 'Terms', 'info'],
  ['/admin/city/arrival', 'Arrival', 'arrival'],
  ['/admin/portal', 'Portal Exchange', 'portal'],
  ['/admin/headquarters', 'Headquarters', 'home'],
  ['/collection/traits', 'Trait lab', 'traits'],
  ['/collection/sets', 'Workshop', 'sets'],
  ['/collection/dex', 'Field station', 'guide'],
  ['/collection/discovered', 'Archives', 'guide'],
  ['/collection/editions', 'Customs', 'studio'],
  ['/collection', 'Vault', 'vault'],
  ['/me/achievements', 'Trophy hall', 'trophy'],
  ['/me', 'Collector records', 'guide'],
  ['/collectors', 'Hall of fame', 'ranks'],
  ['/collector/', 'Residence', 'profile'],
  ['/squigs/listings', 'Market', 'market'],
  ['/squigs', 'Catalogue', 'vault'],
  ['/squig/', 'Passport', 'passport'],
  ['/thread', 'Downtown', 'street'],
  ['/marketplace', 'Malformed Marketplace', 'market'],
  ['/claim', 'Treasury', 'treasury'],
  ['/charm', 'Treasury', 'treasury'],
  ['/settings', 'Studio', 'studio'],
  ['/editions', 'Customs', 'studio'],
  ['/sets/', 'Workshop', 'sets'],
  ['/traits/', 'Trait lab', 'traits'],
  ['/arcade', 'Arcade', 'arcade'],
];
type Item = [string, string];
export function CityShell({
  shop,
  shortcuts,
  signedIn,
  admin,
  children,
  slug,
  avatar,
  balance,
  arcade,
  claim,
}: {
  shop: boolean;
  shortcuts?: ReactNode;
  signedIn: boolean;
  admin: boolean;
  children: ReactNode;
  slug: string | null;
  avatar: string | null;
  balance: string | null;
  arcade: boolean;
  claim: boolean;
}) {
  const path = usePathname();
  const [, label, zone] =
    path === '/'
      ? signedIn
        ? ['', 'Headquarters', 'home']
        : ['', 'Arrival', 'arrival']
      : (districts.find(([prefix]) => path.startsWith(prefix)) ?? [
          '',
          path.startsWith('/admin') && admin ? 'Admin' : 'UglyDex',
          path.startsWith('/admin') && admin ? 'admin' : 'info',
        ]);
  const [menu, setMenu] = useState('');
  const header = useRef<HTMLElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const click = (e: PointerEvent) => {
      if (!header.current?.contains(e.target as Node)) setMenu('');
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        header.current
          ?.querySelector<HTMLButtonElement>('[aria-expanded=true]')
          ?.focus();
        setMenu('');
      }
    };
    document.addEventListener('pointerdown', click);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', click);
      document.removeEventListener('keydown', key);
    };
  }, []);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      el.style.setProperty(
        '--sky-offset',
        Math.min(52, window.scrollY * 0.1) + 'px',
      );
    };
    const move = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', move);
    };
  }, [path]);
  // The Arcade supplies its own sticky controls and exit link.
  if (zone === 'arcade')
    return (
      <>
        <main id="main">{children}</main>
        {shortcuts}
      </>
    );
  const group = (name: string, items: Item[], icon?: ReactNode) => (
    <div className="uc-group">
      <button
        aria-label={name}
        aria-expanded={menu === name}
        onClick={() => setMenu(menu === name ? '' : name)}
      >
        {icon || name}
        <i aria-hidden>⌄</i>
      </button>
      {menu === name && (
        <div className="uc-list">
          {items.map(([href, title]) => (
            <Link
              aria-current={path === href ? 'page' : undefined}
              key={href}
              href={href}
              prefetch={false}
            >
              {title}
            </Link>
          ))}
          {name === 'Account' && (
            <>
              <form action="/api/auth/logout" method="post">
                <button>Sign out</button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
  return (
    <div className="uc" ref={root} data-zone={zone}>
      <header
        ref={header}
        className="uc-bar"
        onClick={(e) => {
          if ((e.target as Element).closest('a')) setMenu('');
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setMenu('');
        }}
      >
        <Link href="/" className="uc-logo" aria-label="UglyDex home">
          <Image
            src="https://i.imgur.com/cFeByAf.png"
            width={66}
            height={66}
            alt="UglyDex"
            priority
          />
        </Link>
        <nav aria-label="Ugly City" className="uc-nav">
          {signedIn ? (
            group('My Dex', [
              ['/', 'Headquarters'],
              ['/collection', 'My collection'],
              ['/collection/dex', 'Field Guide'],
              ['/collection/traits', 'Trait Dex'],
              ['/collection/sets', 'Sets'],
              ['/me/achievements', 'Achievements'],
              ['/me', 'Progress'],
              ['/me/activity', 'Survival & Duels'],
            ])
          ) : (
            <Link href="/">Home</Link>
          )}
          {group('Explore', [
            ['/squigs', 'All Squigs'],
            ...(shop
              ? [['/marketplace', 'Malformed Marketplace'] as Item]
              : []),
            ['/squigs/listings', 'Listed Squigs'],
            ['/editions', 'Customs'],
            ...(admin ? [['/admin/portal', 'Portal Exchange'] as Item] : []),
          ])}
          {group('City', [
            ['/thread', 'Community'],
            ['/collectors', 'Top collectors'],
            ...(admin
              ? ([
                  ['/admin/city/arrival', 'Visitor landing'],
                  ['/admin/headquarters?view=first', 'One Squig preview'],
                  ['/admin/city', 'Display settings'],
                ] as Item[])
              : []),
          ])}
          {arcade && <Link href="/arcade">Arcade</Link>}
          {signedIn &&
            group('Studio', [
              ['/settings/sharing', 'Share Studio'],
              ['/settings/appearance', 'Collector card'],
              ['/#wardrobe', 'Customise HQ'],
            ])}
          {shortcuts}
        </nav>
        {signedIn ? (
          <>
            <Link
              href={claim ? '/claim' : '/charm'}
              className="uc-cash"
              prefetch={false}
            >
              <Image
                src="/claim/charm-coin.webp"
                width={26}
                height={26}
                alt=""
                unoptimized
              />
              {balance ?? '$CHARM'}
            </Link>
            {group(
              'Account',
              [
                ...(slug
                  ? [['/collector/' + slug, 'Public profile'] as Item]
                  : []),
                ['/settings/profile', 'Profile settings'],
                ['/settings/wallets', 'Wallets'],
                ['/charm', 'DRIP balance'],
                ...(claim ? [['/claim', 'Claim $CHARM'] as Item] : []),
                ...(admin ? [['/admin', 'Admin'] as Item] : []),
              ],
              avatar ? (
                <Image
                  src={avatar}
                  width={40}
                  height={40}
                  alt="Account"
                  unoptimized
                />
              ) : undefined,
            )}
          </>
        ) : (
          <Link className="uc-cash" href="/connect">
            Sign in ↗
          </Link>
        )}
      </header>
      <main id="main">
        <div className="uc-location">
          <span>UGLY CITY　/　{label}</span>
        </div>
        {children}
      </main>
    </div>
  );
}
