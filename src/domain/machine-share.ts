export const machineChannel = '1334345680461762671';
export function postLink(input: string) {
  const match =
    /^https:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/([a-z0-9_]{1,15})\/status\/([1-9]\d{14,19})\/?(?:[?#][^\s]*)?$/i.exec(
      input.trim(),
    );
  if (!match) return null;
  const [, handle, id] = match;
  return { id, url: 'https://x.com/' + handle + '/status/' + id };
}
