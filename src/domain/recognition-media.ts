import { z } from 'zod';

export const FIRST_URI =
  'ipfs://bafkreied2znrabqj2yy3er6n2u2s35uuugr6kdo6nf5hvef7h26mxj6wxu';

// The approved self-contained viewer embeds both PNGs.
const digests = {
  'metadata.json':
    '83d65b100609d631b247cdd5352df694a1a3e50dde697a7a90bf3ebccba7d6bd',
  'front.png':
    'ccd6f1238fcae87bcf62e9ec68caea3c2e83cfbca7dfe90ed1290bb622bd4677',
  'back.png':
    '8baa1816c113c91dbe1a1a41072e07a575024da104d34a7488cd68c2c4e3b40c',
  'index.html':
    '2dfac5dc26016e651c8842bd1b3d4eccb78e20a70ad60eddab1f2d19addf5db1',
};
type Asset = keyof typeof digests;
const firstCard = {
  name: 'Squigs | Class of 2026',
  description:
    'Five Squigs, one boat and a questionable amount of adult supervision. Recognition Card #001 celebrates the holders who were here when it was Ugly. Thank you for being part of the Class of 2026. Stay Ugly.',
  background_color: '090C1D',
  attributes: [
    { trait_type: 'Series', value: 'Squigs Recognition Cards' },
    { trait_type: 'Card', value: '#001' },
    { trait_type: 'Class', value: '2026' },
    { trait_type: 'Occasion', value: 'New Year’s Eve' },
    { trait_type: 'Issuer', value: 'Ugly Labs' },
  ],
};
const ipfs = z
  .string()
  .max(300)
  .regex(
    /^ipfs:\/\/(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b(?:afybei|afkrei)[a-z2-7]{52})(?:\/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,100}){0,5}$/,
  );
const metadata = z.object({
  name: z.string().min(1).max(120),
  image: ipfs,
  animation_url: ipfs,
});
const firstMetadata = metadata
  .extend({
    description: z.string(),
    background_color: z.string(),
    attributes: z.array(
      z.strictObject({ trait_type: z.string(), value: z.string() }),
    ),
  })
  .strict();

async function match(asset: Asset, bytes: ArrayBuffer) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('');
  if (hex !== digests[asset])
    throw new Error(
      `${asset} does not match the approved Class of 2026 artwork.`,
    );
}

async function read(file: File, asset: Asset) {
  if (file.size > 5_000_000)
    throw new Error(`Unexpected file size for ${asset}.`);
  const bytes = await file.arrayBuffer();
  await match(asset, bytes);
  return new File([bytes], asset, {
    type: asset === 'index.html' ? 'text/html' : 'image/png',
  });
}

export async function previewFirst(file: File) {
  return URL.createObjectURL(await read(file, 'index.html'));
}

async function getFile(uri: string, limit: number, approved?: Asset) {
  if (!ipfs.safeParse(uri).success)
    throw new Error('Enter an ipfs:// CID with an optional file path.');
  const pinata = 'https://gateway.pinata.cloud/ipfs/';
  const filebase = 'https://ipfs.filebase.io/ipfs/';
  const gateways =
    approved === 'index.html' ? [filebase, pinata] : [pinata, filebase];
  let mismatch: unknown;
  for (const gateway of [...gateways, 'https://ipfs.io/ipfs/']) {
    const url = gateway + uri.slice(7);
    try {
      const result = await fetch(url, {
        signal: AbortSignal.timeout(20000),
        redirect: 'error',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      if (!result.ok || !result.body) continue;
      const reader = result.body.getReader();
      const parts: ArrayBuffer[] = [];
      let length = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > limit) {
          await reader.cancel();
          throw new Error('File too large.');
        }
        parts.push(value.slice().buffer);
      }
      if (length) {
        const bytes = await new Blob(parts).arrayBuffer();
        if (approved) {
          try {
            await match(approved, bytes);
          } catch (error) {
            mismatch = error;
            continue;
          }
        }
        return {
          url,
          bytes,
          type: result.headers.get('content-type') || '',
        };
      }
    } catch {
      // Some public gateways are rate-limited or disallow cross-origin reads.
    }
  }
  if (mismatch) throw mismatch;
  throw new Error(
    `Could not read ${uri}. Check the pin and file size, then retry after propagation.`,
  );
}

export async function verifyMedia(uri: string, first: boolean) {
  const meta = await getFile(
    uri,
    100_000,
    first && uri === FIRST_URI ? 'metadata.json' : undefined,
  );
  const result = (first ? firstMetadata : metadata).safeParse(
    JSON.parse(new TextDecoder().decode(meta.bytes)),
  );
  if (!result.success)
    throw new Error(
      'Expected card metadata with name, IPFS image and IPFS animation_url.',
    );
  const { image, animation_url, ...fields } = result.data;
  if (first && JSON.stringify(fields) !== JSON.stringify(firstCard))
    throw new Error('The Class of 2026 metadata has changed.');
  const [front, viewer] = await Promise.all([
    getFile(image, 20_000_000, first ? 'front.png' : undefined),
    getFile(animation_url, 30_000_000, first ? 'index.html' : undefined),
  ]);
  if (
    !first &&
    (!front.type.startsWith('image/') ||
      !/^(text\/html|video\/mp4)/i.test(viewer.type))
  ) {
    throw new Error(
      'Check that the gateway serves an image and HTML or MP4 viewer.',
    );
  }
  return {
    name: fields.name,
    viewer: viewer.url,
    front: front.url,
    // Only the exact approved viewer may run in the isolated card preview.
    verifiedHtml: first ? new TextDecoder().decode(viewer.bytes) : undefined,
  };
}

// Allows a dashboard-only publish with no API key or paid CAR import.
export function folderMetadata(value: string) {
  const base = 'ipfs://' + value.trim().replace(/^ipfs:\/\//, '');
  if (!ipfs.safeParse(base).success || base.slice(7).includes('/'))
    throw new Error('Paste the CID of the public media folder from Pinata.');
  return JSON.stringify(
    {
      ...firstCard,
      image: base + '/front.png',
      animation_url: base + '/index.html',
    },
    null,
    2,
  );
}

async function upload(file: File, jwt: string) {
  const body = new FormData();
  body.append('network', 'public');
  body.append('file', file);
  const res = await fetch('https://uploads.pinata.cloud/v3/files', {
    method: 'POST',
    body,
    headers: { Authorization: 'Bearer ' + jwt },
    redirect: 'error',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(90000),
  });
  if (!res.ok)
    throw new Error(
      `Pinata could not upload ${file.name} (HTTP ${res.status}). Check the upload key and account limits.`,
    );
  const { data } = await res.json();
  const uri = 'ipfs://' + data?.cid;
  if (
    data?.network !== 'public' ||
    !ipfs.safeParse(uri).success ||
    uri.slice(7).includes('/')
  )
    throw new Error('Pinata did not confirm a public CID.');
  return uri;
}

// Only called on explicit publish. Never persist or relay the key through UglyDex.
export async function publishFirst(files: File[], jwt: string) {
  if (!jwt.trim())
    throw new Error('A short-lived Pinata upload key is required.');
  const assets: Asset[] = ['front.png', 'back.png', 'index.html'];
  const [front, back, viewer] = await Promise.all(
    assets.map((asset) => {
      const file = files.find((f) => f.name === asset);
      if (!file)
        throw new Error(
          'Select front.png, back.png and index.html from the media folder.',
        );
      return read(file, asset);
    }),
  );
  const key = jwt.trim();
  const image = await upload(front, key);
  await upload(back, key);
  const animation_url = await upload(viewer, key);
  const json = JSON.stringify({ ...firstCard, image, animation_url }, null, 2);
  return upload(
    new File([json], 'metadata.json', { type: 'application/json' }),
    key,
  );
}
