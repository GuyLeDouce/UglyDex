type Highlight = {
  tokenId: number;
  image: string | null;
  uglyPoints: number | null;
};
// Keep each public lineup stable across shares without giving away the ranking.
export function profileChoices(highlights: Highlight[]) {
  const seen = new Set<number>();
  const choices = highlights
    .flatMap(({ tokenId, image, uglyPoints }) => {
      if (!image || uglyPoints === null || seen.has(uglyPoints)) return [];
      seen.add(uglyPoints);
      return [{ tokenId, image, points: uglyPoints }];
    })
    .slice(0, 3);
  const order = (id: number) => Math.imul(id, 0x9e3779b1) >>> 0;
  return choices.length < 2
    ? []
    : choices.sort((a, b) => order(a.tokenId) - order(b.tokenId));
}
