/* eslint-disable @next/next/no-img-element -- ImageResponse requires image primitives. */
import 'server-only';
import { ImageResponse } from 'next/og';
import { cardFonts } from './trading-card-render';
import type { ShareCard } from '@/domain/sharing';

export function renderProfilePoster(
  card: ShareCard,
  art: Record<number, string | null>,
) {
  const layout = card.collectorLayout!;
  const photos = card.tokens
    .flatMap((id) => (art[id] ? [art[id]] : []))
    .slice(0, 3);
  if (!photos.length && art[0]) photos.push(art[0]);
  const name = card.title.trim();
  const title = name.length > 27 ? name.slice(0, 26) + '…' : name;
  const size = Math.min(104, Math.floor(690 / Math.max(1, title.length)));
  const stats = [
    layout.squigs + (layout.squigs === 1 ? ' Squig' : ' Squigs'),
    ...(layout.level !== null ? ['Level ' + layout.level] : []),
  ];
  const stack =
    photos.length === 3
      ? [
          [589, 136, 310, -12],
          [892, 67, 224, 11],
          [888, 320, 232, 7],
        ]
      : photos.length === 2
        ? [
            [602, 96, 342, -10],
            [849, 232, 284, 10],
          ]
        : [[670, 98, 431, 8]];
  return new ImageResponse(
    <div
      style={{
        display: 'flex',
        width: 1200,
        height: 630,
        backgroundColor: '#110d2b',
        backgroundImage:
          'radial-gradient(ellipse at 80% 48%, #7647cc 0%, #221953 40%, #090e21 80%)',
        color: '#fff7de',
        fontFamily: 'Lilita',
        overflow: 'hidden',
      }}
    >
      {Array.from({ length: 5 }, (_, i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            left: 604 - i * 60,
            top: 48 - i * 60,
            width: 530 + i * 120,
            height: 530 + i * 120,
            borderRadius: '50%',
            border: '3px solid #ac83ff',
            opacity: 0.32 - i * 0.055,
          }}
        />
      ))}
      <div
        style={{
          position: 'absolute',
          left: 56,
          top: 46,
          display: 'flex',
          alignItems: 'center',
          fontSize: 49,
          color: '#73faff',
        }}
      >
        UGLYDEX
        <span
          style={{
            marginLeft: 20,
            fontFamily: 'Montserrat',
            fontSize: 19,
            letterSpacing: 3,
            color: '#f0dfff',
          }}
        >
          SQUIGS RELOADED
        </span>
      </div>
      <div
        style={{
          position: 'absolute',
          top: 177,
          left: 57,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
        }}
      >
        <div
          style={{
            background: '#ffcf4e',
            color: '#19112e',
            fontSize: 23,
            letterSpacing: 2,
            padding: '5px 16px',
            borderRadius: 5,
            transform: 'rotate(-3deg)',
          }}
        >
          COLLECTOR
        </div>
        <div
          style={{
            display: 'flex',
            height: 135,
            alignItems: 'center',
            fontSize: size,
            textShadow: '0px 6px #6335af',
          }}
        >
          {title}
        </div>
        <div style={{ fontSize: 40, color: '#73faff' }}>
          {stats.join('   ·   ')}
        </div>
        {layout.completion !== null && (
          <div
            style={{ marginTop: 12, fontFamily: 'Montserrat', fontSize: 23 }}
          >
            {layout.completion.toFixed(1) + '% Field Guide mastery'}
          </div>
        )}
      </div>
      <div
        style={{
          position: 'absolute',
          left: 58,
          bottom: 44,
          fontSize: 29,
          color: '#ff9fdd',
        }}
      >
        Explore the collection at uglydex.com
      </div>
      {photos.length === 0 && (
        <div
          style={{
            position: 'absolute',
            left: 672,
            top: 225,
            color: '#ffcf4e',
            fontSize: 80,
            transform: 'rotate(-10deg)',
          }}
        >
          STAY UGLY
        </div>
      )}
      {photos.map((src, i) => {
        const [left, top, width, angle] = stack[i];
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              display: 'flex',
              left,
              top,
              padding: 9,
              borderRadius: 27,
              backgroundColor: ['#78ffec', '#ffcf4e', '#ff8ee0'][i],
              transform: 'rotate(' + angle + 'deg)',
              boxShadow: '0px 15px 25px #09041e99',
            }}
          >
            <img
              width={width}
              height={width}
              src={src}
              style={{ borderRadius: 19, objectFit: 'cover' }}
              alt=""
            />
          </div>
        );
      })}
    </div>,
    { width: 1200, height: 630, fonts: cardFonts() },
  );
}
