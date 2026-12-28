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
  animation_url: FIRST_URI.replace('metadata.json', 'index.html'),
};

describe('Recognition card media', () => {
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
    await expect(verifyMedia(FIRST_URI, true)).rejects.toThrow('changed');
    const files = ['front.png', 'back.png', 'index.html'].map(
      (name) => new File(['wrong'], name),
    );
    await expect(previewFirst(files[2])).rejects.toThrow('approved');
    await expect(publishFirst(files, 'fake')).rejects.toThrow('approved');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('handles a gateway failure and reads future metadata with raw and directory CIDs', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.startsWith('https://ipfs.io/')) throw new Error('unavailable');
      if (url.endsWith('metadata.json')) return Response.json(media);
      const type = url.endsWith('.html') ? 'text/html' : 'image/png';
      return new Response('data', { headers: { 'content-type': type } });
    });
    vi.stubGlobal('fetch', fetch);
    const verified = await verifyMedia(FIRST_URI, false);
    expect(verified.front).toBe('https://gateway.pinata.cloud/ipfs/' + cid);
    expect(verified.viewer).toContain('index.html');
    expect(fetch).toHaveBeenCalledTimes(6);
    expect(fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ credentials: 'omit', redirect: 'error' }),
    );
  });
});
