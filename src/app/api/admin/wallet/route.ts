import { adminActor } from '@/server/admin';
import { isAddress } from 'viem';
export async function GET(req: Request) {
  if (!(await adminActor())?.startsWith('collector:'))
    return new Response(null, { status: 404 });
  const params = new URL(req.url).searchParams;
  const owner = params.get('owner');
  const key = process.env.WALLET_ALCHEMY_KEY?.trim();
  const json = (value: unknown) =>
    Response.json(value, { headers: { 'Cache-Control': 'private, no-store' } });
  if (!owner) return json({ enabled: !!process.env.PRIVY_APP_ID });
  if (!isAddress(owner)) return new Response(null, { status: 400 });
  if (!key) return new Response(null, { status: 503 });
  const query = new URLSearchParams({
    owner,
    pageSize: '24',
    withMetadata: 'true',
  });
  const page = params.get('page');
  if (page) query.set('pageKey', page);
  try {
    const result = await fetch(
      'https://eth-sepolia.g.alchemy.com/nft/v3/' +
        encodeURIComponent(key) +
        '/getNFTsForOwner?' +
        query,
      {
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
        redirect: 'error',
      },
    );
    if (!result.ok) throw Error();
    const data = await result.json();
    if (!Array.isArray(data.ownedNfts)) throw Error();
    return json({
      next: data.pageKey,
      items: data.ownedNfts.map(
        (n: {
          contract: { address: string };
          tokenId: string;
          tokenType: string;
          balance: string;
          name?: string;
          image?: { thumbnailUrl?: string; cachedUrl?: string };
        }) => {
          const image = n.image?.thumbnailUrl || n.image?.cachedUrl;
          return {
            contract: n.contract.address,
            id: n.tokenId,
            type: n.tokenType,
            balance: n.balance,
            name: n.name,
            image:
              image &&
              /^https:\/\/([\w-]+\.)*(alchemy\.com|alchemyapi\.io|alchemynft\.com)\//i.test(
                image,
              )
                ? image
                : null,
          };
        },
      ),
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
