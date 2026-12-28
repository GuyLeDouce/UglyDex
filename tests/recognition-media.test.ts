import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FIRST_URI,
  folderMetadata,
  previewFirst,
  publishFirst,
  verifyMedia,
} from '@/domain/recognition-media';

afterEach(() => vi.unstubAllGlobals());

const cid = 'bafkreibm6jg3ux5qumhcn2b3flc3tyu6dylb4xa7u5bf44yegnrjhc4yeq';
const media = {
  name: 'Squigs | Class of 2026',
  image: 'ipfs://' + cid,
  animation_url:
    'ipfs://bafybeifk7yu6nppqv7yvrwuvwbrduth4riwp4r33jowtnwen2rhn3vrjkm/index.html',
};

describe('Recognition card media', () => {
  it('uses the approved standalone JSON CID and rejects substituted bytes from every gateway', async () => {
    expect(FIRST_URI).toBe(
      'ipfs://bafkreied2znrabqj2yy3er6n2u2s35uuugr6kdo6nf5hvef7h26mxj6wxu',
    );
    const fetch = vi.fn(async () => Response.json(media));
    vi.stubGlobal('fetch', fetch);
    await expect(verifyMedia(FIRST_URI, true)).rejects.toThrow('metadata.json');
    expect(fetch).toHaveBeenCalledTimes(3);
  });
  it('creates an edition with the actual dashboard folder CID and never accepts web URLs', () => {
    expect(JSON.parse(folderMetadata(cid))).toMatchObject({
      name: 'Squigs | Class of 2026',
      image: 'ipfs://' + cid + '/front.png',
      animation_url: 'ipfs://' + cid + '/index.html',
    });
    expect(() => folderMetadata('https://other.invalid')).toThrow();
    expect(() => folderMetadata(cid + '/metadata.json')).toThrow();
  });
  it('does not send requests to arbitrary targets or accept path traversal', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    for (const path of [
      'https://example.org',
      FIRST_URI + '/../a',
      FIRST_URI + '?a',
      FIRST_URI + '/%2f',
      'ipfs://foo',
    ]) {
      await expect(verifyMedia(path, true)).rejects.toThrow('ipfs://');
    }
    expect(fetch).not.toHaveBeenCalled();
  });
  it('rechecks both links in metadata before loading either', async () => {
    const fetch = vi.fn(async () =>
      Response.json({ ...media, animation_url: 'https://example.org' }),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(verifyMedia(FIRST_URI, false)).rejects.toThrow(
      'animation_url',
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('rejects a replacement card and any unapproved local files before publishing', async () => {
    const fetch = vi.fn(async () =>
      Response.json({
        ...media,
        description: 'new card',
        background_color: '090C1D',
        attributes: [],
      }),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(verifyMedia('ipfs://' + cid, true)).rejects.toThrow('changed');
    const files = ['front.png', 'back.png', 'index.html'].map(
      (name) => new File(['wrong'], name),
    );
    await expect(previewFirst(files[2])).rejects.toThrow('approved');
    await expect(publishFirst(files, 'fake')).rejects.toThrow('approved');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('reads the viewer from an alternative gateway if the first cannot serve HTML', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.startsWith('https://ipfs.io/'))
        return new Response(null, { status: 429 });
      if (url === 'https://gateway.pinata.cloud/ipfs/' + FIRST_URI.slice(7))
        return Response.json(media);
      if (!url.endsWith('.html'))
        return new Response('image', {
          headers: { 'content-type': 'image/png' },
        });
      if (url.startsWith('https://gateway.pinata.cloud/'))
        return new Response(null, { status: 403 });
      return new Response('<html>another edition</html>', {
        headers: { 'content-type': 'text/html' },
      });
    });
    vi.stubGlobal('fetch', fetch);
    const result = await verifyMedia(FIRST_URI, false);
    expect(result.viewer).toBe(
      'https://ipfs.filebase.io/ipfs/' + media.animation_url.slice(7),
    );
    expect(result.verifiedHtml).toBeUndefined();
    await expect(verifyMedia(FIRST_URI, true)).rejects.toThrow('metadata.json');
  });
  it('handles a gateway failure and reads future metadata with raw and directory CIDs', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.startsWith('https://gateway.pinata.cloud/'))
        throw new Error('unavailable');
      if (url === 'https://ipfs.filebase.io/ipfs/' + FIRST_URI.slice(7))
        return Response.json(media);
      const type = url.endsWith('.html') ? 'text/html' : 'image/png';
      return new Response('data', { headers: { 'content-type': type } });
    });
    vi.stubGlobal('fetch', fetch);
    const verified = await verifyMedia(FIRST_URI, false);
    expect(verified.front).toBe('https://ipfs.filebase.io/ipfs/' + cid);
    expect(verified.viewer).toContain('index.html');
    expect(fetch).toHaveBeenCalledTimes(6);
    expect(fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ credentials: 'omit', redirect: 'error' }),
    );
  });
});
