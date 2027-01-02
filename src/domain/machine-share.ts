export const machineChannel = '1334345680461762671';

export function postLink(input: string) {
  const raw = input.trim();
  if (
    raw.length > 512 ||
    !/^https:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com(?:[/?#]|$)/i.test(
      raw,
    ) ||
    /[\s\\]/.test(raw) ||
    Array.from(raw).some(
      (ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127,
    )
  )
    return null;
  const link = new URL(raw);
  link.hostname = 'x.com';
  // Collapse mobile share, media and tracking variants of the same post.
  const status =
    /^\/([a-z0-9_]{1,15}|i\/web)\/status\/([1-9]\d{0,19})(?:\/(?:photo|video)\/\d+)?\/?$/i.exec(
      link.pathname,
    );
  if (status) {
    const [, handle, id] = status;
    return { id, url: 'https://x.com/' + handle + '/status/' + id };
  }
  return link.href.length <= 512 ? { id: null, url: link.href } : null;
}
