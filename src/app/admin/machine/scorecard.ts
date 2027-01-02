import type { WeekScore } from './weekly';

const fmt = (n: number) => n.toLocaleString('en-US');
const ink = '#101020',
  yellow = '#ffdf09';

// Decoration must never block a collector's receipt.
async function optional<T>(loadAsset: () => Promise<T>): Promise<T | null> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      loadAsset(),
      new Promise<null>((resolve) => {
        timer = window.setTimeout(() => resolve(null), 4000);
      }),
    ]);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

function load(src: string) {
  return optional(async () => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = src;
    await image.decode();
    return image;
  });
}

// The visible preview and download use the exact same pixels. Only local
// art and aggregate Collector results go into the image.
export async function drawCard(
  canvas: HTMLCanvasElement,
  score: WeekScore,
  title: string,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('Canvas unavailable');
  const c = ctx;
  const preferred =
    getComputedStyle(canvas).getPropertyValue('--font-lilita-one').trim() ||
    'Impact';
  const [logo, left, right, coin, brand, font] = await Promise.all([
    load(title),
    load('/arcade/210.webp'),
    load('/arcade/328.webp'),
    load('/claim/charm-coin.webp'),
    load('/brand/squigs-reloaded.webp'),
    optional(() => document.fonts.load('48px ' + preferred)),
  ]);
  const family = font ? preferred : 'Impact, Arial Black';
  const size = 1200;
  canvas.width = canvas.height = size;
  function box(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    color: string,
    stroke = 7,
  ) {
    c.beginPath();
    if (c.roundRect) c.roundRect(x, y, w, h, r);
    else c.rect(x, y, w, h);
    c.fillStyle = color;
    c.fill();
    if (stroke) {
      c.strokeStyle = ink;
      c.lineWidth = stroke;
      c.stroke();
    }
  }
  function label(
    s: string,
    x: number,
    y: number,
    px: number,
    color = ink,
    edge = 0,
    max = 1060,
  ) {
    c.font = px + 'px ' + family + ',sans-serif';
    if (c.measureText(s).width > max)
      c.font =
        Math.floor((px * max) / c.measureText(s).width) +
        'px ' +
        family +
        ',sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    if (edge) {
      c.strokeStyle = ink;
      c.lineWidth = edge;
      c.strokeText(s, x, y + 4);
      c.strokeText(s, x, y);
    }
    c.fillStyle = color;
    c.fillText(s, x, y);
  }
  const sky = c.createLinearGradient(0, 0, 0, size);
  sky.addColorStop(0, '#8ae5ff');
  sky.addColorStop(1, '#1766ee');
  c.fillStyle = sky;
  c.fillRect(0, 0, size, size);
  c.save();
  c.translate(600, 550);
  for (let i = 0; i < 20; i++) {
    c.rotate(Math.PI / 10);
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(1200, 0);
    c.lineTo(1200, 160);
    c.fillStyle = '#ffffff30';
    c.fill();
  }
  c.restore();
  for (let x = 10; x < size; x += 23)
    for (let y = 10; y < size; y += 23) {
      c.beginPath();
      c.arc(x, y, 2.7, 0, Math.PI * 2);
      c.fillStyle = '#1658bf33';
      c.fill();
    }
  for (let i = 0; i < 12; i++) {
    c.save();
    c.translate(
      i % 2 ? 1180 - ((i * 83) % 232) : 20 + ((i * 83) % 232),
      38 + ((i * 97) % 68),
    );
    c.rotate(i * 1.3);
    box(-8, -18, 16, 36, 4, [yellow, '#ff6ab1', '#fff', '#57ffb8'][i % 4], 3);
    c.restore();
  }
  c.save();
  c.beginPath();
  if (c.roundRect) c.roundRect(0, 0, size, 503, 95);
  else c.rect(0, 0, size, 503);
  c.clip();
  // Keep each portrait at its native aspect ratio and align the faces beside the title.
  const portrait = (img: HTMLImageElement, center: number, height: number) => {
    const width = (height * img.naturalWidth) / img.naturalHeight;
    c.drawImage(img, center - width / 2, 500 - height, width, height);
  };
  if (left) portrait(left, 154, 375);
  if (right) portrait(right, 1046, 313);
  c.restore();
  c.save();
  c.translate(600, 195);
  c.rotate(-0.045);
  if (logo) c.drawImage(logo, -320, -128, 640, 256);
  else {
    label('MALFORMED', 0, -42, 88, yellow, 10, 580);
    label('MACHINE', 0, 54, 88, 'white', 10, 580);
  }
  c.restore();
  box(56, 448, 1088, 625, 52, ink);
  box(56, 434, 1088, 625, 52, '#fffdf2', 10);
  box(297, 379, 606, 93, 43, '#246fea');
  label(
    'WEEK ' +
      fmt(score.week) +
      '  •  ' +
      (score.partial ? 'RECORDED SPINS' : 'COLLECTOR'),
    600,
    428,
    47,
    'white',
    7,
    555,
  );
  if (coin) c.drawImage(coin, 383, 490, 65, 65);
  label('$CHARM WON', coin ? 638 : 600, 528, 49);
  label(fmt(score.won), 600, 649, 190, yellow, 16, 991);
  const net = score.won - score.spent;
  label(
    fmt(score.spent) +
      ' SPENT    /    ' +
      (net > 0 ? '+' : '') +
      fmt(net) +
      ' NET',
    600,
    767,
    45,
    ink,
    0,
    956,
  );
  const stats = [
    [score.symbols, 'SQUIG SYMBOLS', '#c8b2ff'],
    [score.stars, 'FREE SYMBOLS', '#72edbb'],
    [score.unlocked, 'SPINS UNLOCKED', '#8ddcff'],
  ] as const;
  stats.forEach(([v, name, fill], i) => {
    const x = 95 + i * 344;
    box(x, 817, 322, 153, 26, ink);
    box(x, 811, 322, 153, 26, fill);
    label(fmt(v), x + 161, 870, 86, 'white', 8, 284);
    label(name, x + 161, 934, 34, ink, 0, 290);
  });
  label(
    fmt(score.paid + score.free) +
      ' SPINS   •   ' +
      fmt(score.free) +
      ' FREE   •   ' +
      fmt(score.paid) +
      ' PAID',
    600,
    1016,
    39,
  );
  if (brand) c.drawImage(brand, 72, 1084, 166, 96);
  else label('SQUIGS', 155, 1137, 37, yellow, 6);
  label('SIMULATED RESULTS', 598, 1137, 37, 'white', 6);
  label('UGLYDEX.COM', 996, 1137, 37, yellow, 6);
}

// Some browsers restrict data URLs. Keep the same download link when
// the asynchronous PNG encoder is the only available export path.
export async function cardPng(canvas: HTMLCanvasElement): Promise<string> {
  try {
    const url = canvas.toDataURL('image/png');
    if (url.startsWith('data:image/png;base64,')) return url;
  } catch {
    // Try the blob encoder below.
  }
  return new Promise<string>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) return reject(new Error('PNG encoding failed'));
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    }, 'image/png');
  });
}
