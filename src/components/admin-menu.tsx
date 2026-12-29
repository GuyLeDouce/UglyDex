'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import './admin-menu.css';

export function AdminMenu({
  groups,
  city,
}: {
  groups: Record<string, string[][]>;
  city: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const path = usePathname();
  const floating = !city || path.startsWith('/arcade');
  useEffect(() => {
    if (!open) return;
    const el = dialog.current!;
    el.showModal();
    const media = window.matchMedia('(max-width: 900px)');
    const close = () => el.close();
    media.addEventListener('change', close);
    window.addEventListener('popstate', close);
    return () => {
      media.removeEventListener('change', close);
      window.removeEventListener('popstate', close);
    };
  }, [open]);
  const filtered = Object.entries(groups)
    .map(([label, links]) => ({
      label,
      links: links.filter(([href, title]) =>
        (label + ' ' + title + ' ' + href)
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      ),
    }))
    .filter((g) => g.links.length);
  return (
    <>
      <button
        type="button"
        className={'dex-admin-toggle' + (floating ? ' dex-admin-float' : '')}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setQuery('');
          setOpen(true);
        }}
      >
        Admin
      </button>
      {open &&
        createPortal(
          <dialog
            className="dex-admin-sheet"
            aria-labelledby="dex-admin-heading"
            ref={dialog}
            onClose={() => setOpen(false)}
            onClick={(e) => {
              if (e.target === e.currentTarget) dialog.current?.close();
            }}
          >
            <div className="dex-admin-panel">
              <div className="dex-admin-heading">
                <h2 id="dex-admin-heading">Admin shortcuts</h2>
                <button
                  type="button"
                  aria-label="Close admin menu"
                  onClick={() => dialog.current?.close()}
                >
                  ✕
                </button>
              </div>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find a setting or preview"
                aria-label="Search admin shortcuts"
              />
              <div className="dex-admin-links" key={query}>
                {filtered.map(({ label, links }) => (
                  <section key={label}>
                    <h3>{label}</h3>
                    <div>
                      {links.map(([href, title]) => {
                        const standalone = [
                          '/admin/city-v2',
                          '/admin/ugly-city',
                        ].includes(href);
                        const current =
                          (path === '/admin/headquarters' &&
                          new URLSearchParams(window.location.search).get(
                            'view',
                          ) === 'first'
                            ? path + '?view=first'
                            : path) === href;
                        return (
                          <Link
                            key={href}
                            href={href}
                            prefetch={false}
                            aria-current={current ? 'page' : undefined}
                            target={standalone ? '_blank' : undefined}
                            rel={standalone ? 'noopener' : undefined}
                            onClick={() => dialog.current?.close()}
                          >
                            {title}
                            {standalone ? ' ↗' : ''}
                          </Link>
                        );
                      })}
                    </div>
                  </section>
                ))}
                {!filtered.length && <p>No matching shortcuts.</p>}
              </div>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
