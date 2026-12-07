/* UglyDex native Maw practice client. Port of the committed Arcade client at 5c65dba.
 * No iframe, no remote runtime, no redeemable balance. Original presentation
 * scoped to a shadow root; server settles only free practice outcomes.
 */
(function () {
  'use strict';
  window.UglyDexMawMount = function (host, persistent = false, rehearsal = false) {
    if (rehearsal) persistent = false;
    const root = host.shadowRoot || host.attachShadow({mode:'open'});
    root.replaceChildren();
    const lifetime = new AbortController();
    const timers = new Set();
    const intervals = new Set();
    const setTimeout = (fn, ms) => {
      const id = window.setTimeout(() => { timers.delete(id); if (!lifetime.signal.aborted) fn(); }, ms);
      timers.add(id); return id;
    };
    const clearTimeout = id => { window.clearTimeout(id); timers.delete(id); };
    const setInterval = (fn, ms) => {
      const id = window.setInterval(() => { if (!lifetime.signal.aborted) fn(); }, ms);
      intervals.add(id); return id;
    };
    const clearInterval = id => { window.clearInterval(id); intervals.delete(id); };
    const $ = id => root.getElementById(id);
    const styles = document.createElement('link');
    styles.rel='stylesheet'; styles.href='/arcade/maw/original.css';
    const template = document.createElement('template');
    template.innerHTML="<div class=\"maw-root\">\n<div class=\"mawtools\"><span class=\"freebadge\"><b></b> <span id=\"modeBadge\">PRACTICE · NO VALUE</span></span><span style=\"flex:1\"></span><button id=\"sound\" aria-label=\"Turn sound on\" title=\"Sound\">♫</button><button id=\"info\" aria-label=\"Game information\" title=\"Game information\">ⓘ</button></div><main><section class=\"scene\" aria-label=\"Ugly City skyline\"><div class=\"sceneart\"></div><div class=\"scenecontent\"><div class=\"eyebrow peach\">UGLY ARCADE</div><h1>ENTER THE <em>MAW</em></h1><p>A Squigs Reloaded slot game</p></div><button id=\"city\" title=\"Switch Ugly City lighting\" aria-label=\"Switch Ugly City lighting\"><span>✧</span> UGLY CITY</button></section>\n<div class=\"layout\"><section class=\"cabinet\" aria-label=\"Slot machine\"><div class=\"marquee\"><span class=\"lamps\"><i></i><i></i><i></i></span><strong>THE MAW MACHINE</strong><span class=\"lamps\"><i></i><i></i><i></i></span></div><section class=\"reactor\" aria-label=\"Maw Overload multiplier\"><div class=\"reactor-icon\" aria-hidden=\"true\"><img src=\"/arcade/wild.webp\" alt=\"\"></div><div class=\"reactor-copy\"><strong>MAW OVERLOAD</strong><small>Wild + Portal charges the core</small></div><div class=\"capacitor\" id=\"capacitor\" aria-label=\"0 of 3 charges\"><i></i><i></i><i></i></div><button id=\"frenzyEntry\" class=\"frenzy-entry\" disabled><img src=\"/arcade/maw.webp\" alt=\"\"><span>Feeding Frenzy<small id=\"frenzyPrice\">Practice · natural portals only</small></span></button></section><div class=\"playfield\"><div class=\"rupture\" id=\"rupture\" hidden><div class=\"rupture-inner\"><img src=\"/arcade/maw.webp\" alt=\"\"><small id=\"ruptureMode\"></small><strong id=\"ruptureFactor\"></strong><span id=\"ruptureAward\"></span></div></div><div id=\"payoutReveal\" class=\"payout-reveal\" role=\"status\" aria-live=\"polite\" aria-atomic=\"true\" hidden><div class=\"payout-card\"><img src=\"/arcade/maw.webp\" alt=\"\"><span id=\"payoutTitle\"></span><strong id=\"payoutMultiple\"></strong><b id=\"payoutCredits\"></b><small id=\"payoutDetail\"></small></div></div><div id=\"winflash\" aria-hidden=\"true\"></div><div class=\"reelbox\" id=\"reels\" role=\"img\" aria-label=\"Five reels\"></div></div>\n<section class=\"chain\" aria-label=\"Cascade multiplier ladder\"><div class=\"chainhead\"><strong>CASCADE LADDER</strong><span id=\"chainCount\">First win pays 1×</span></div><div id=\"rungs\"></div></section>\n<div id=\"fundsNotice\" class=\"ua-funds\" hidden>Practice mode has no redeemable wallet.</div><div class=\"ticker\" aria-live=\"polite\"><span id=\"statusLight\"></span><span id=\"status\">Ready to spin</span><small>5 PAYLINES</small></div>\n<div class=\"console\"><div class=\"stats\"><div><label>Balance</label><strong id=\"balance\"></strong></div><div><label>Last win</label><strong id=\"lastWin\"></strong></div><div><label>Total bet</label><strong id=\"bet\"></strong></div></div>\n<div class=\"controlrow\"><div class=\"betcontrols\"><div class=\"steps\"><button id=\"minus\" aria-label=\"Decrease bet\">−</button><button id=\"plus\" aria-label=\"Increase bet\">+</button></div><button id=\"max\">Max bet</button></div><button id=\"spin\"><span class=\"spinicon\">⟳</span> <span id=\"spintext\">SPIN</span></button><button id=\"auto\"><span>⟳</span> Auto spin</button></div></div>\n</section>\n<aside><section class=\"guide daily\"><div class=\"sectiontop\"><div class=\"eyebrow\">MODE</div></div><h2 id=\"acctTitle\">Practice</h2><p id=\"rankDate\">No leaderboard</p><div id=\"who\"></div><p style=\"font-size:13px;color:#d4c1d0\" id=\"acctNote\">Free practice. No wallet, no balance, nothing to win or keep.</p><a class=\"dialogbtn\" href=\"/arcade/wallet\" style=\"display:block;text-align:center;text-decoration:none;padding:10px;border:1px solid #f5b397;border-radius:8px\">Wallet status</a><button id=\"identity\" style=\"margin-top:8px\">Practice account</button></section><section class=\"guide\"><div class=\"sectiontop\"><div class=\"eyebrow\">UGLYDEX</div><span class=\"indexmark\">✳</span></div><h2>Symbol guide</h2><div id=\"guidelist\"></div><button id=\"archive\">Maw archive <span id=\"found\">0 / 5</span></button><button id=\"paytable\">View full paytable <span>＋</span></button></section></aside></div>\n</main>\n<dialog id=\"modal\"><button id=\"close\" aria-label=\"Close dialog\">×</button><div id=\"contents\"></div></dialog></div>";
    root.append(styles,template.content.cloneNode(true));
    const MawEngine = (function () {
  'use strict';
  const WILD = 5, SCATTER = 6;
  const WEIGHTS = Object.freeze([25, 23, 19, 15, 10, 5, 3]);
  const pool = WEIGHTS.flatMap((count, symbol) => Array(count).fill(symbol));
  const LINES = [[1,1,1,1,1], [0,0,0,0,0], [2,2,2,2,2], [0,1,2,1,0], [2,1,0,1,2]];
  const PAYTABLE = [[1.5,5.25,18.5], [2,6.75,24], [3.5,9.5,37.5], [4.75,16.5,59], [9.25,31,114]];
  for (const table of [LINES, PAYTABLE]) {
    table.forEach(Object.freeze);
    Object.freeze(table);
  }
  // Rejection sampling gives each integer an equal number of 32-bit representations.
  const buffer = new Uint32Array(512);
  let cursor = buffer.length;
  function randomInt(limit) {
    const ceiling = 4294967296 - (4294967296 % limit);
    let value;
    do {
      if (cursor === buffer.length) {
        globalThis.crypto.getRandomValues(buffer);
        cursor = 0;
      }
      value = buffer[cursor++];
    } while (value >= ceiling);
    return value % limit;
  }
  function lineAward(symbols) {
    let best = null;
    for (let symbol = 0; symbol < PAYTABLE.length; symbol++) {
      let length = 0;
      while (length < 5 && (symbols[length] === symbol || symbols[length] === WILD)) length++;
      if (length < 3) continue;
      const units = PAYTABLE[symbol][length - 3];
      if (!best || units > best.units) best = {symbol, length, units};
    }
    return best;
  }
  function evaluate(grid, bet, factor = 1) {
    const wins = [];
    LINES.forEach((rows, line) => {
      const result = lineAward(rows.map((row, reel) => grid[reel][row]));
      if (!result) return;
      const {symbol, length, units} = result;
      const cells = rows.slice(0, length).map((row, reel) => [reel, row]);
      wins.push({line, symbol, length, cells, amount: units * (bet / LINES.length) * factor});
    });
    return wins;
  }
  const ORIGINAL_LADDER = Object.freeze([1,1.5,2,5,10,20,50,100,200,500]);
  const LADDER = Object.freeze([...ORIGINAL_LADDER,750,1000]);
  const MAX_WIN = 4444;
  function cascades(start,bet,factor,draw=randomInt,startWave=0,budget=MAX_WIN*bet,ladder=LADDER) {
    const waves=[];
    let board=start;
    let award=0;
    while(award<budget){
      const multiplier=ladder[Math.min(startWave+waves.length,ladder.length-1)];
      const wins=evaluate(board,bet,factor*multiplier);
      if(!wins.length)break;
      // A crossing cell pays on each eligible line and is removed exactly once.
      const removed=board.map(()=>new Set());
      let amount=0;
      for(const win of wins){
        for(const [col,row] of win.cells)removed[col].add(row);
        win.amount=Math.min(win.amount,budget-award-amount);
        amount+=win.amount;
      }
      const origins=[];
      const next=board.map((column,col)=>{
        const kept=[0,1,2].filter(row=>!removed[col].has(row));
        const fresh=Array.from({length:3-kept.length},()=>pool[draw(100)]);
        origins.push([...fresh.map(()=>null),...kept]);
        return [...fresh,...kept.map(row=>column[row])];
      });
      waves.push({board,wins,next,origins,multiplier,amount});
      award+=amount;
      board=next;
    }
    return {waves,finalGrid:board,award};
  }
  // One persistent three-cell capacitor per total-bet setting.
  const OVERLOAD = Object.freeze([[2,600],[3,250],[5,100],[10,40],[25,9],[100,1]].map(Object.freeze));
  function overloadFactor(draw = randomInt) {
    let roll = draw(1000);
    for (const [factor,weight] of OVERLOAD) {
      if (roll < weight) return factor;
      roll -= weight;
    }
    throw new RangeError('Invalid overload draw');
  }
  function spin(bet, free = false, draw = randomInt, charge = 0, startWave = 0, alreadyPaid = 0, extendedLadder = true) {
    if (!Number.isSafeInteger(bet) || bet <= 0 || bet % LINES.length) {
      throw new RangeError('The total bet must be a positive multiple of five.');
    }
    const initialGrid = Array.from({length: 5}, () => Array.from({length: 3}, () => pool[draw(100)]));
    const grid = initialGrid.map(column => column.slice());
    const scatterCount = initialGrid.flat().filter(id => id === SCATTER).length;
    const freeAward = scatterCount >= 3 ? (free ? 2 : 3) : 0;
    let mawReel = null, factor = 1;
    if (free) {
      mawReel = draw(5);
      grid[mawReel].fill(WILD);
      const roll = draw(100);
      factor = roll < 70 ? 2 : roll < 95 ? 3 : 5;
    }
    if (![0,1,2].includes(charge)) throw new RangeError('Invalid stored charge');
    const charged = !free && scatterCount > 0 && initialGrid.some(column => column.includes(WILD));
    const overload = charged && charge === 2 ? overloadFactor(draw) : 0;
    const nextCharge = charged ? (charge+1)%3 : charge;
    const waveOffset=free?startWave:0;
    const remaining=extendedLadder?Math.max(0,bet*MAX_WIN-alreadyPaid):Infinity;
    const chain=cascades(grid,bet,factor,draw,waveOffset,remaining-bet*overload,extendedLadder?LADDER:ORIGINAL_LADDER);
    const totalWin=chain.award+bet*overload;
    const maxWinHit=totalWin>=remaining;
    const wins=chain.waves.flatMap(w=>w.wins);
    return {waveOffset,initialGrid, grid, wins, charged, nextCharge, overload, waves:chain.waves, finalGrid:chain.finalGrid, totalWin,maxWinHit,roundPayout:alreadyPaid+totalWin,
      factor, mawReel, freeAward:maxWinHit?0:freeAward, scatterCount};
  }
  return Object.freeze({WILD, SCATTER, WEIGHTS, LINES, PAYTABLE, ORIGINAL_LADDER, LADDER, MAX_WIN, cascades, OVERLOAD, overloadFactor, spin, lineAward, evaluate});
})();
    // Original eight-bar arcade score, synthesized locally after the player enables sound.
const ArcadeAudio = (() => {
  let ctx, master, timer, step = 0;
  function tone(midi, length, wave, level, delay = 0, slide = 0) {
    if (!ctx || !timer) return;
    const when = ctx.currentTime + delay, osc = ctx.createOscillator(), amp = ctx.createGain();
    const hz = 440 * 2 ** ((midi - 69) / 12);
    osc.type = wave;
    osc.frequency.setValueAtTime(hz, when);
    if (slide) osc.frequency.exponentialRampToValueAtTime(hz * slide, when + length);
    amp.gain.setValueAtTime(.0001, when);
    amp.gain.exponentialRampToValueAtTime(level, when + .009);
    amp.gain.exponentialRampToValueAtTime(.0001, when + length);
    osc.connect(amp).connect(master); osc.start(when); osc.stop(when + length + .01);
  }
  function beat() {
    if (document.hidden) return;
    const bass = [36,36,39,34,36,43,39,34][Math.floor(step / 8) % 8];
    if (step % 2 === 0) tone(bass, .22, 'triangle', .22);
    if (step % 4 === 0) tone(45, .095, 'sine', .35, 0, .23);
    if (step % 4 === 2) tone(90,.048,'square',.018,0,.45);
    const phrase = [12,null,19,15,null,22,19,null];
    if (phrase[step % 8] !== null) tone(bass + 12 + phrase[step%8], .18,'sine',.12);
    step++;
  }
  async function toggle() {
    if (timer) { clearInterval(timer); timer = null; await ctx.suspend(); return false; }
    ctx ||= new AudioContext();
    if (!master) { master = ctx.createGain(); master.gain.value=.26; master.connect(ctx.destination); }
    await ctx.resume(); timer=setInterval(beat, 150); beat(); return true;
  }
  function effect(kind) {
    if (kind==='charge') [65,72].forEach((n,i)=>tone(n,.2,'triangle',.4,i*.09));
    if (kind==='overload') [48,55,63,72,79,87].forEach((n,i)=>tone(n,.38,'triangle',.5,i*.07));
    if (kind==='stop') tone(68,.06,'triangle',.38,0,.7);
    if (kind==='spin') tone(54,.2,'sine',.35,0,2);
    if (kind==='maw') {tone(36,.65,'sawtooth',.25,0,.25);tone(80,.4,'triangle',.35,.45,1.5);}
    if (kind==='win') [0,4,7,12].forEach((n,i)=>tone(72+n,.27,'triangle',.45,i*.085));
  }
  function cascade(index){
    const key=[48,51,55,58,60,63,67,70,72,79][Math.min(index,9)];
    tone(key,.28,'triangle',.4);tone(key+7,.22,'sine',.35,.09);
  }
  function dispose(){ if(timer) clearInterval(timer); timer=null; if(ctx) ctx.close().catch(()=>{}); }
  return {toggle,effect,cascade,dispose};
})();

    function dispose() {
      lifetime.abort();
      for (const id of timers) window.clearTimeout(id);
      for (const id of intervals) window.clearInterval(id);
      timers.clear(); intervals.clear();
      ArcadeAudio.dispose();
      root.replaceChildren();
    }
    try {
    
const E = MawEngine;
const symbols = [
  ['Ugly Cap #210','210','#b4c496'], ['Bandana #212','212','#c5b2d1'],
  ['Space Cowboy #2748','2748','#e5bd9c'], ['3D Specs #328','328','#a8c7bf'],
  ['Beige Half Cut #1497','1497','#e4c17d'], ['Mutation Wild','wild','#553e5b'], ['Portal Scatter','scatter','#54405f']
];
const opening = [[0,2,1],[3,1,5],[1,4,0],[6,0,3],[4,3,2]];
let buyMultiple=null;
let bets = [5,10,25,50,100,250,500,1000];
let playerName='', playerDay='';
const UNIT=()=>persistent?'practice credits':'practice points';
const balText=n=>persistent?fmt(n):'Practice';
const fresh=()=>({balance:0,bet:25,free:0,last:0,bonusTotal:0,charges:{},revision:0});
let archive=[], statistics=null;

function preservePortraits(column){
  const added=[...new Set(column.filter(id=>id<5&&!archive.includes(id)))];
  archive.push(...added);
  $('found').textContent=archive.length+' / 5';
  return added;
}
$('found').textContent=archive.length+' / 5';
$('archive').onclick=()=>{
  openDialog('<div class="eyebrow peach">UGLYDEX · MAW ARCHIVE</div><h2>What the Maw ate</h2><p>When the Maw eats a Squig, its portrait survives here. Discover all five in Feeding Frenzy.</p><div class="specimens">'+symbols.slice(0,5).map(([name,file],id)=>'<div class="'+(archive.includes(id)?'discovered':'unseen')+'"><img src="/arcade/'+file+'.webp" alt=""><strong>'+name+'</strong><small>'+(archive.includes(id)?'Recovered':'Undiscovered')+'</small></div>').join('')+'</div>');
};
let state=fresh(), busy=false, autoLeft=0, autoTimer, pendingSpin=null;
state.charges=Object.fromEntries(bets.map(b=>[b,[0,1,2].includes(state.charges?.[b])?state.charges[b]:0]));
function paintCharge(value){
  [...$('capacitor').children].forEach((node,i)=>node.classList.toggle('full',i<value));
  $('capacitor').setAttribute('aria-label',value+' of 3 charges');
  $('capacitor').parentElement.classList.toggle('primed',value===2);
}
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
const fmt=n=>n.toLocaleString('en-US');

function message(text){$('status').textContent=text;}
function tile(id){
  const node=document.createElement('div'), img=new Image();
  node.className='tile'+(id>=5?' special':id===4?' legend':'');
  node.style.setProperty('--bg',symbols[id][2]);
  img.src='/arcade/'+symbols[id][1]+'.webp'; img.alt=symbols[id][0]; node.append(img); return node;
}
function draw(grid) {
  $('reels').replaceChildren(...grid.map(col=>{
    const reel=document.createElement('div');reel.className='reel';reel.append(...col.map(tile));return reel;
  }));
  $('reels').setAttribute('aria-label',grid.map((col,i)=>'Reel '+(i+1)+': '+col.map(id=>symbols[id][0]).join(', ')).join('. '));
}
function refresh(){
  const notice=root.getElementById('fundsNotice');if(notice)notice.hidden=!persistent||!playerName||state.free>0||state.balance>=state.bet;
  paintCharge(state.charges[state.bet]);
  for(const id of ['archive','info','paytable'])$(id).disabled=busy;
  $('identity').disabled=busy||autoLeft>0;
  const lock=busy || state.free>0 || autoLeft>0 || !!pendingSpin;
  $('balance').textContent=balText(state.balance);$('bet').textContent=fmt(state.bet);
  $('lastWin').textContent=fmt(state.last);
  $('spintext').textContent=busy?'SPINNING':state.free?'FREE SPIN':'SPIN';
  $('minus').disabled=lock||state.bet===bets[0];$('plus').disabled=$('max').disabled=lock||state.bet===bets.at(-1);
  const insufficient=persistent&&!pendingSpin&&state.free===0&&state.balance<state.bet;
  $('spin').disabled=busy||autoLeft>0||!playerName||insufficient||(rehearsal&&!state.free);$('auto').disabled=rehearsal||state.free>0||!playerName||(busy&&!autoLeft)||insufficient;
  $('auto').textContent=autoLeft?'■ Stop ('+autoLeft+')':'⟳ Auto spin';
  $('frenzyEntry').disabled=!persistent||!playerName||busy||state.free>0||autoLeft>0||!!pendingSpin||buyMultiple===null||state.balance<buyMultiple*state.bet;
  $('frenzyPrice').textContent=buyMultiple===null?'Natural portals only':'Buy · '+fmt(buyMultiple*state.bet)+' practice credits';
}
function stopAuto(){clearTimeout(autoTimer);autoLeft=0;refresh();}
function openDialog(html){
  stopAuto();$('contents').innerHTML=html;if(!$('modal').open)$('modal').showModal();
}
let portalTimer;
function schedulePortal(){
  clearTimeout(portalTimer);
  const pending=state.free;
  if(!pending||busy||document.hidden||$('modal').open||!playerName)return;
  portalTimer=setTimeout(()=>{
    if(!busy&&!document.hidden&&!$('modal').open&&(state.free)>0)play(true);
  },950);
}
document.addEventListener('visibilitychange',schedulePortal,{signal:lifetime.signal});
$('modal').addEventListener('close',schedulePortal);
async function rupture(factor,bet){
  const layer=$('rupture');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  layer.hidden=false;layer.classList.remove('burst');
  $('ruptureMode').textContent='THIRD CHARGE · CORE BREACH';
  $('ruptureFactor').textContent='OVERLOAD';
  $('ruptureAward').textContent='Breaking the core…';
  paintCharge(3);ArcadeAudio.effect('maw');
  await wait(reduced?180:760);
  layer.classList.add('burst');$('ruptureFactor').textContent=factor+'×';
  $('ruptureAward').textContent=fmt(bet)+' bet × '+factor+' = +'+fmt(bet*factor)+' '+UNIT();
  ArcadeAudio.effect('overload');
  await wait(reduced?1100:2100);
  layer.hidden=true;
}
let activeLadder, rungNodes;
function setLadder(extended){
  const ladder=extended?E.LADDER:E.ORIGINAL_LADDER;
  if(activeLadder===ladder)return;
  activeLadder=ladder;
  rungNodes=ladder.map(factor=>{
    const node=document.createElement('span');node.textContent=fmt(factor)+'×';return node;
  });
  const rungs=$('rungs');
  rungs.replaceChildren(...rungNodes);
  rungs.style.setProperty('--rung-count',ladder.length);
  rungs.style.setProperty('--mobile-rung-count',extended?6:ladder.length);
  markWave(state.free?state.portalWaves:0);
}
function markWave(count){
  const active=Math.min(count,activeLadder.length)-1;
  rungNodes.forEach((n,i)=>{n.className=i===active?'active':i<active?'passed':'';});
  $('chainCount').textContent=count?'Win '+count+' · '+fmt(activeLadder[active])+'×':'First win pays 1×';
}
setLadder(false);
async function tumble(result){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let subtotal=0;
  for(const [index,wave] of result.waves.entries()){
    const number=(result.waveOffset||0)+index+1;
    markWave(number);
    const reels=[...$('reels').children];
    for(const win of wave.wins)for(const [col,row] of win.cells)reels[col].children[row].classList.add('crumble');
    subtotal+=wave.amount;
    message('Win '+number+' · '+wave.multiplier+'×'+(result.factor>1?' × '+result.factor+' Maw':'')+' · +'+fmt(wave.amount));
    $('lastWin').textContent=fmt(subtotal);
    ArcadeAudio.cascade(index);
    await wait(reduced?190:660);
    for(const [col,reel] of reels.entries()){
      const old=[...reel.children];
      const origins=wave.origins[col];
      const count=origins.filter(row=>row===null).length;
      const entries=origins.map((row,y)=>{
        const node=row===null?tile(wave.next[col][y]):old[row];
        node.classList.remove('linked','crumble');
        return node;
      });
      reel.replaceChildren(...entries);
      if(!reduced)entries.forEach((node,y)=>{
        const distance=origins[y]===null?count:y-origins[y];
        if(distance)node.animate([{transform:'translateY(calc(-'+distance+' * (100% + 3px)))'},{transform:'translateY(0)'}],{duration:360,easing:'cubic-bezier(.35,.02,.7,1)'});
      });
    }
    $('reels').setAttribute('aria-label',wave.next.map((c,i)=>'Reel '+(i+1)+': '+c.map(id=>symbols[id][0]).join(', ')).join('. '));
    await wait(reduced?120:470);
  }
}
function revealPayout(title,credits,bet,detail){
  $('payoutTitle').textContent=title;
  $('payoutMultiple').textContent=fmt(credits/bet)+'×';
  $('payoutCredits').textContent=fmt(credits)+' '+UNIT()+(true?' (practice)':' won');
  $('payoutDetail').textContent=detail;
  $('payoutReveal').hidden=false;
}
async function play(portalOnly=false,buyFrenzy=false,quotedMultiple=buyMultiple){
  if(busy||$('modal').open||!playerName||(rehearsal&&!state.free))return;
  const archiveBefore=[...archive];
  if(persistent&&!pendingSpin&&!state.free&&state.balance<state.bet){stopAuto();message('Insufficient Practice Credits · choose a lower wager');return;}
  $('payoutReveal').hidden=true;
  busy=true;refresh();markWave(state.free?state.portalWaves:0);
  let priorCharge, result, free, settledBet;
    try{
      const packet=await settleSpin(portalOnly,buyFrenzy,quotedMultiple);
      if(lifetime.signal.aborted)return;
      settledBet=packet.bet;result=packet.result;free=packet.free;priorCharge=packet.priorCharge;
      applyRules(packet.rules);applyState(packet.state);playerDay=packet.day;
    }catch(error){
      if(lifetime.signal.aborted)return;
      busy=false;stopAuto();if(error.rules)applyRules(error.rules);if(error.state)applyState(error.state);
      message(error.message);refresh();return;
    }
  $('spin').disabled=true;refresh();
  paintCharge(priorCharge);
  // Keep the settled credit changes hidden until the reels have stopped.
  $('balance').textContent=balText(state.balance-result.totalWin);$('lastWin').textContent='—';
  message(free?'Feeding Frenzy · The Maw is watching':'Reels in motion…');
  ArcadeAudio.effect('spin');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('winflash').className='';
  draw(result.initialGrid);
  const reels=[...$('reels').children];reels.forEach(r=>r.classList.add('rolling'));
  const timers = reels.map((reel,column) => {
    let frame=column;
    if(reduced) return null;
    return setInterval(()=>{frame++;reel.replaceChildren(...[0,1,2].map(row=>tile((frame*3+row+column)%7)));},95);
  });
  await wait(reduced?40:350);
  for(const [i,reel] of reels.entries()){
    clearInterval(timers[i]);reel.replaceChildren(...result.initialGrid[i].map(tile));
    reel.classList.remove('rolling');ArcadeAudio.effect('stop');await wait(reduced?10:115);
  }
  if(result.charged){
    result.grid.forEach((col,x)=>col.forEach((id,y)=>{if(id===5||id===6)reels[x].children[y].classList.add('linked');}));
    paintCharge(priorCharge+1);ArcadeAudio.effect('charge');
    message('Wild + Portal · Core charge '+(priorCharge+1)+' / 3');
    await wait(reduced?100:600);
    if(result.overload)await rupture(result.overload,settledBet);
  }
  let recovered=[];
  if(free){
    const target=reels[result.mawReel];target.classList.add('feast');message('The Maw devours reel '+(result.mawReel+1)+' · '+result.factor+'× multiplier');
    ArcadeAudio.effect('maw');await wait(reduced?100:780);
    recovered=persistent?archive.filter(id=>!archiveBefore.includes(id)):preservePortraits(result.initialGrid[result.mawReel]);
    target.replaceChildren(...result.grid[result.mawReel].map(tile));target.classList.remove('feast');target.classList.add('mutated');
    $('reels').setAttribute('aria-label','Reel '+(result.mawReel+1)+' mutated into three wilds. Win multiplier '+result.factor+'.');
    await wait(reduced?50:420);
  }
  await tumble(result);
  if(result.totalWin){
    ArcadeAudio.effect('win');
    const legendary=result.wins.some(w=>w.symbol===4);
    $('winflash').textContent=(legendary?'✦ LEGENDARY · ':result.totalWin>=10*settledBet?'BIG WIN · ':'WIN · ')+'+'+fmt(result.totalWin);
    $('winflash').className='show'+(legendary?' gold':'');
  }
  const lines=result.wins.length;
  const outcome=result.totalWin?'Won '+fmt(result.totalWin)+' · '+lines+' '+(lines===1?'line':'lines')+' / '+result.waves.length+' '+(result.waves.length===1?'wave':'waves'):'No line win';
  const remaining=state.free;
  message(outcome+(free?' · '+result.factor+'× · '+remaining+' free left':'')+(recovered.length?' · '+recovered.length+' archived':''));
  if(result.overload)message('Maw Overload '+result.overload+'× · +'+fmt(settledBet*result.overload)+' · Total win '+fmt(result.totalWin));
  else if(result.charged)message(outcome+' · Core '+result.nextCharge+'/3');
  if(result.maxWinHit){
    busy=false;stopAuto();
    const cap=E.MAX_WIN*settledBet;
    if(result.roundPayout>cap){
      revealPayout('MAX WIN HIT',result.roundPayout,settledBet,'Previously credited before the new limit');
      message('Feeding Frenzy complete · existing payout exceeds the new '+fmt(E.MAX_WIN)+'× limit');
      loadRanks();
      return;
    }
    revealPayout('MAX WIN HIT',cap,settledBet,free?'Feeding Frenzy complete · full round payout':'Maximum round payout');
    message('MAX WIN HIT · '+fmt(E.MAX_WIN)+'× · '+fmt(cap)+' '+UNIT()+' for this round');
    loadRanks();
    return;
  }
  if(result.totalWin>50*settledBet){
    revealPayout('Big win',result.totalWin,settledBet,'Single spin · '+fmt(settledBet)+' bet');
    await wait(1800);
  }
  if(free && !remaining){
    revealPayout('Feeding Frenzy complete',state.bonusTotal,settledBet,'Total bonus payout · '+fmt(settledBet)+' bet');
  }
  busy=false;refresh();
  loadRanks();
  if(result.freeAward){stopAuto();message(free?'Portal retrigger · +2 free spins · '+remaining+' remaining':'Portal open · 3 automatic free spins');schedulePortal();return;}
  if(free&&remaining){schedulePortal();return;}
  if(free&&!remaining)message('Frenzy complete · '+fmt(state.bonusTotal)+' '+UNIT()+' in bonus wins');
  if(autoLeft){autoLeft--;refresh();if(autoLeft)autoTimer=setTimeout(()=>play(),900);}
}
$('spin').onclick=()=>play(state.free>0);
$('auto').onclick=()=>{if(autoLeft)stopAuto();else{autoLeft=10;refresh();play();}};
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopAuto();},{signal:lifetime.signal});
for(const [id,delta] of [['plus',1],['minus',-1],['max',99]])$(id).onclick=()=>{state.bet=bets[Math.min(bets.length-1,Math.max(0,bets.indexOf(state.bet)+delta))];refresh();};
$('frenzyEntry').onclick=()=>{
  if(!persistent||busy||state.free||pendingSpin||buyMultiple===null||state.balance<buyMultiple*state.bet)return;
  const bet=state.bet, revision=pstate.revision, price=bet*buyMultiple;
  openDialog('<div class="eyebrow peach">PRACTICE ONLY</div><h2>Enter Feeding Frenzy?</h2><p>Use '+fmt(price)+' non-redeemable practice credits to start three free spins at a '+fmt(bet)+' credit bet. No CHARM or prizes.</p><button id="confirmFrenzy" class="dialogbtn">Start bonus · '+fmt(price)+' practice credits</button>');
  $('confirmFrenzy').onclick=async()=>{
    if(busy)return;
    busy=true;$('modal').close();refresh();
    try{
      const packet=await requestApi({kind:'BUY_BONUS',revision,bet,confirm:'PRACTICE_ONLY'});
      if(lifetime.signal.aborted)return;
      if(packet.bonusPurchased!==true)throw Error('Bonus response could not be confirmed.');
      applyRules(packet.rules);applyState(packet.state);
      message('Feeding Frenzy started · 3 free spins');loadRanks();
    }catch(error){
      if(lifetime.signal.aborted)return;
      try{await loadPracticeWallet();}catch{playerName='';}
      message('Bonus request: '+error.message+' · wallet reconciled when available');
    }finally{
      if(!lifetime.signal.aborted){busy=false;refresh();schedulePortal();}
    }
  };
};
$('sound').onclick=async()=>{const active=await ArcadeAudio.toggle();$('sound').setAttribute('aria-label',active?'Mute sound':'Turn sound on');$('sound').setAttribute('aria-pressed',String(active));$('sound').title=active?'Mute sound':'Turn sound on';};
$('city').onclick=()=>{const active=root.querySelector('.scene').classList.toggle('lit');$('city').innerHTML=active?'✦ &nbsp; NEON CITY':'✧ &nbsp; UGLY CITY';$('city').setAttribute('aria-pressed',String(active));};
$('close').onclick=()=>$('modal').close();
$('modal').addEventListener('click',ev=>{if(ev.target===$('modal')){const r=$('modal').getBoundingClientRect();if(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom)$('modal').close();}});
function guide(){
  openDialog('<div class="eyebrow peach">UGLYDEX FIELD GUIDE</div><h2>Rules & payouts</h2><p>Five fixed paylines run left to right. Match at least three symbols starting on reel one. Each line pays its highest eligible award. Your total bet is split equally across the five lines.</p><div class="linekeys">'+E.LINES.map((rows,i)=>'<span title="Line '+(i+1)+'">'+Array.from({length:15},(_,n)=>'<i class="'+(rows[n%5]===Math.floor(n/5)?'on':'')+'"></i>').join('')+'</span>').join('')+'</div><table><thead><tr><th>Symbol</th><th>3</th><th>4</th><th>5</th></tr></thead><tbody>'+E.PAYTABLE.map((p,i)=>'<tr><td>'+symbols[i][0]+'</td>'+p.map(v=>'<td>'+v+'×</td>').join('')+'</tr>').join('')+'</tbody></table><p>Multipliers in the table apply to the stake per line.</p><h3>Cascade ladder</h3><p>All winning lines on one board pay at one rung. Winning tiles disappear once, surviving tiles fall in their columns, and fresh tiles fill the gaps. Each consecutive winning board advances the ladder. Each rung pays '+activeLadder.map(n=>fmt(n)+'×').join(', ')+', in order. Later waves repeat the top rung. '+(activeLadder===E.LADDER?'The entire round pays up to 4,444× the selected bet, including Overload and any Feeding Frenzy it triggers. A bought Frenzy has the same cap. Reaching the cap ends the round.':'The total round payout is uncapped.')+' A losing board ends the chain. Each paid spin starts at 1×. A Portal carries the triggering spin’s winning waves through every automatic free spin. An empty free spin holds the rung.</p><p>The free-spin Maw factor multiplies every wave. Overload awards are separate. Portals and Overload charges are checked only on the opening grid.</p><h3>Maw Overload</h3><p>A paid spin opening with both a Wild and a Portal anywhere earns one charge. Three charges at the same bet release an extra award on top of line wins, even when no line pays. Each bet keeps its own meter between visits. Free spins do not charge it.</p><p>Overload pays the total bet × 2 (60%), × 3 (25%), × 5 (10%), × 10 (4%), × 25 (0.9%) or × 100 (0.1%).</p><h3>Feeding Frenzy</h3><p>Three or more Portal Scatters anywhere on the opening grid of a paid spin award three automatic free spins at the triggering bet. '+(buyMultiple===null?'Bonus purchases are closed today.':'You can buy the three spins for '+buyMultiple+'× your bet.')+' A bought Frenzy starts its ladder at 1×. Scatters do not pay a line win. A Mutation Wild substitutes for any portrait.</p><p>On each free spin, the Maw chooses one of five reels equally, swallows all three symbols and returns three wilds. Swallowed portraits are recorded in your practice-session Maw archive. The whole spin gets 2× (70%), 3× (25%) or 5× (5%). Three or more Portal Scatters on a bonus spin’s opening grid award two extra free spins before the Maw changes a reel. Extra spins can retrigger too.</p><p>Auto Spin runs up to ten spins and pauses when the bonus opens.</p>');
}
$('paytable').onclick=guide;
$('info').onclick=()=>openDialog('<div class="eyebrow peach">UGLY ARCADE · TEST PREVIEW</div><h2>Enter the Maw</h2><p>The Watchers came to study us. Now something underneath Ugly City is watching them.</p><p><strong>Test preview.</strong> This build runs on a fake test ledger. Arcade credits here have no value, nothing can be redeemed, and no real CHARM or NFT is involved. Every account opens at zero credits; get test credits from the test wallet.</p><p>The reel engine is the public Enter the Maw client engine, unmodified. The server that settles spins is a new test implementation, so bets, the bonus price and the leaderboard are provisional and not confirmed as the original live game&#8217;s settings.</p><p>Portraits come from the collector&#8217;s UglyDex cards. Character art by Vince / Ugly Labs; no general-use licence is granted. The skyline, Maw creature, feature icons and synthesized score are original arcade artwork and audio.</p><button id="showRules" class="dialogbtn">Rules &amp; payouts</button>');
$('info').addEventListener('click',()=>{$('showRules').onclick=guide;});
$('guidelist').innerHTML=[[5,'Mutation Wild','Substitutes'],[6,'Portal Scatter','Triggers free spins'],[4,'Legendary 1/1','Beige Half Cut']].map(([i,title,desc])=>'<div class="entry"><img src="/arcade/'+symbols[i][1]+'.webp" alt=""><span><strong>'+title+'</strong><small>'+desc+'</small></span></div>').join('');
draw(opening);refresh();if(state.free)message('Feeding Frenzy · '+state.free+' free spins remaining');

    /*
  Production adapter: PRACTICE MODE. No wallet, no balance, no credits, no CHARM, no prizes.
  Spins call /api/arcade/maw/practice/spin, which runs the public engine and returns an outcome in
  practice points (no value). Practice state lives in this page only and is never saved.
*/

let pstate={balance:0,bet:25,free:0,last:0,bonusTotal:0,charges:{},revision:0,portalWaves:0,roundPaid:0};
function applyRules(rules){
  if(!rules)return;
  setLadder(rules.extendedLadder);bets=rules.bets;buyMultiple=persistent&&rules.buyMultiple===20?20:null;
  if(!state.free&&!bets.includes(state.bet))state.bet=bets.at(-1);
}
function applyState(next){
  const balance=persistent?next.balance:0;
  pstate={...next,balance};
  state={...next,balance,bet:next.free?next.bet:Math.min(next.bet,bets.at(-1)),charges:Object.fromEntries(bets.map(b=>[b,next.charges[b]||0]))};
  if(persistent&&Array.isArray(next.archive)){archive=[...new Set(next.archive.filter(id=>Number.isInteger(id)&&id>=0&&id<5))];$('found').textContent=archive.length+' / 5';}
}
async function requestApi(body){
  let response,packet;
  try{
    response=await fetch(persistent?'/api/arcade/practice/wallet':'/api/arcade/maw/practice/spin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',credentials:'same-origin',signal:lifetime.signal});
    packet=await response.json().catch(()=>null);
  }catch{const e=new Error('Connection interrupted. Tap Spin to try again.');e.transient=true;throw e;}
  if(response.ok&&packet&&packet.practice===true&&(packet.rules?.buyMultiple===null||(persistent&&packet.rules?.buyMultiple===20))&&
    (persistent?packet.nonRedeemable===true&&Number.isFinite(packet.state?.balance)&&packet.state.balance>=0:packet.state?.balance===0))return packet;
  const e=new Error(packet?.error||'The practice spin could not be completed.');
  e.code=response.status;e.transient=response.status>=500;throw e;
}
async function loadPracticeWallet(){
  const response=await fetch('/api/arcade/practice/wallet',{cache:'no-store',credentials:'same-origin',signal:lifetime.signal});
  const packet=await response.json();
  if(!response.ok||packet.practice!==true||packet.nonRedeemable!==true||packet.enabled!==true)throw Error('Persistent practice is unavailable.');
  applyRules(packet.rules);applyState(packet.state);renderStats(packet.statistics);
}
async function settleSpin(portalOnly=false){
  if(!persistent)return requestApi({portalOnly,bet:state.bet,state:{free:pstate.free,bet:pstate.bet,portalWaves:pstate.portalWaves,roundPaid:pstate.roundPaid,bonusTotal:pstate.bonusTotal,charges:pstate.charges,revision:pstate.revision}});
  pendingSpin ||= {kind:'SPIN',revision:pstate.revision,bet:state.free?pstate.bet:state.bet};
  try{const packet=await requestApi(pendingSpin);pendingSpin=null;return packet;}
  catch(error){
    if(!error.transient){pendingSpin=null;try{await loadPracticeWallet();}catch{playerName='';}}
    throw error;
  }
}
function identity(){
  $('identity').style.display='none';
  $('who').textContent=rehearsal?'Isolated bonus rehearsal · no credits, no records':persistent?'Persistent practice · no value, no prizes':'Practice mode · no wallet, no balance, no prizes';
  $('acctNote').textContent=rehearsal?'Test three initial free spins. Reload to repeat. Nothing is saved.':persistent?'Credits persist between visits. Never redeemable, no CHARM.':'Free practice. No wallet, no balance, nothing to win or keep.';
  $('modeBadge').textContent=rehearsal?'BONUS REHEARSAL · UNSAVED':persistent?'PERSISTENT PRACTICE · NO VALUE':'PRACTICE · NO VALUE';
  $('fundsNotice').textContent='Not enough Practice Credits for this wager. Lower the wager to keep playing.';
}
function showLogin(){}
function renderStats(value){
  if(!persistent||!value||!Number.isFinite(value.spins))return;
  statistics=value;
  $('rankDate').textContent=fmt(value.spins)+' spins · '+fmt(value.purchases)+' bonus purchases';
}
async function loadRanks(){
  if(!persistent)return;
  try{
    const res=await fetch('/api/arcade/practice/wallet',{cache:'no-store',credentials:'same-origin',signal:lifetime.signal});
    if(res.ok){const packet=await res.json();if(!lifetime.signal.aborted)renderStats(packet.statistics);}
  }catch{/* The game settlement remains authoritative. */}
}
if(persistent){
  const statsButton=document.createElement('button');
  statsButton.className='dialogbtn';statsButton.textContent='Personal practice records';
  $('identity').parentElement.append(statsButton);
  statsButton.onclick=()=>{
    const s=statistics;
    const rows=s?.best?.filter(row=>Number.isFinite(row.award)&&Number.isInteger(row.rank))||[];
    openDialog('<div class="eyebrow peach">PRIVATE · NON-REDEEMABLE</div><h2>Personal best spins</h2>'+(s?'<p>'+fmt(s.spins)+' spins · '+fmt(s.spent)+' credits spent · '+fmt(s.won)+' credits won</p>':'<p>Records are loading.</p>')+(rows.length?'<table><thead><tr><th>Rank</th><th>Practice win</th></tr></thead><tbody>'+rows.map(row=>'<tr><td>'+row.rank+'</td><td>'+fmt(row.award)+'</td></tr>').join('')+'</tbody></table>':'<p>No recorded wins yet.</p>'));
  };
}
(function boot(){
  playerName=persistent?'':'Practice';
  applyRules({extendedLadder:true,bets:bets,buyMultiple:null});
  state={...fresh(),balance:0,charges:Object.fromEntries(bets.map(b=>[b,0]))};
  const label=root.querySelector('.stats div label');if(label)label.textContent=persistent?'Practice balance':'Wallet';
  if(rehearsal){pstate={...pstate,free:3};applyState(pstate);}
  identity();refresh();message(rehearsal?'Bonus rehearsal · press Free Spin to begin':persistent?'Loading practice wallet…':'Practice mode · free play, no value · press Spin');
  if(persistent)loadPracticeWallet().then(()=>{if(lifetime.signal.aborted)return;playerName='Practice';refresh();message('Persistent practice · no value · '+(state.free?'resuming bonus':'ready'));schedulePortal();}).catch(()=>{if(!lifetime.signal.aborted)message('Practice wallet unavailable. Reload to retry.');});
  
})();
$('info').onclick=()=>openDialog('<div class="eyebrow peach">UGLY ARCADE · PRACTICE MODE</div><h2>Enter the Maw</h2><p>The Watchers came to study us. Now something underneath Ugly City is watching them.</p><p><strong>Practice only, no value.</strong> '+(persistent?'The shared Practice wallet starts at 1,000 Credits and resets to 1,000 below 10 after the final spin of a round or bonus. Practice Credits have no redemption value.':'Free practice points are not saved or redeemable.')+' Real CHARM is not used, and the exchange is switched off.</p><p>The reel engine is the public Enter the Maw client engine, unmodified. Spins are resolved by a new practice endpoint, not the original game server, so the bet sizes shown and the rules are the client&#8217;s published defaults and are not confirmed as the original game&#8217;s settings. '+(persistent?'Feeding Frenzy can be purchased using practice credits only; records are private personal bests.':'Bonus purchases and records are unavailable in this unsaved mode.')+'</p><p>Character art by Vince / Ugly Labs, from the collector&#8217;s UglyDex cards. No general-use asset licence is granted.</p><button id="showRules" class="dialogbtn">Rules &amp; payouts</button>');

    } catch (error) { dispose(); throw error; }
    return dispose;
  };
})();
