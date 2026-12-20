import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// Publish just the standalone game's portrait and move definitions at build time.
// No map assets, input handlers, network requests or game saves run on detail pages.
export const dynamic = 'force-static';

export async function GET() {
  const html = await readFile(
    join(process.cwd(), 'public/city-release.html'),
    'utf8',
  );
  const blocks = Array.from(
    html.matchAll(/^\/\/ portrait:start\n([\s\S]*?)^\/\/ portrait:end$/gm),
    (match) => match[1],
  );
  if (blocks.length !== 10)
    throw new Error('Incomplete Ugly City portrait source');
  const script = `(() => {
'use strict'
const requestedSquig=null
let launchToken, ownedCards, threads, tick, s
const item=id=>threads.find(t=>t.id===id)
const hero=()=>cast[s.hero], unit=()=>s
${blocks.join('\n')}
window.uglyCityPortrait=(canvas,no,og,traits)=>{
 const clean=traits.filter(([slot])=>allSlots.includes(slot))
 threads=clean.map(([slot,name])=>({slot,name,token:no,id:traitKey(slot,name)}))
 buildRoster({roster:[{no,og,traits:clean}]})
 const {k,look}=ownedCards[0]
 s={hero:k,og,token:no}
 tick=0
 const ctx=canvas.getContext('2d')
 ctx.clearRect(0,0,96,96)
 ctx.imageSmoothingEnabled=false
 player(ctx,48,89,look.Legend?74:80,k,2,0,look,no)
 const h=hero(), moves=moveList(), sig=signature(no)
 return {type:sig?.name||h[0],accent:h[1],hp:h[2],special:sig?.move||h[6],effect:sig?.desc,ability:h[7],
   moves:loadout().map(i=>moves[i])}
}
})();`;
  return new Response(script, {
    headers: { 'Content-Type': 'text/javascript; charset=utf-8' },
  });
}
