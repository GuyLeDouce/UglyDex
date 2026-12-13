'use strict';

(function () {
  const symbols = [
    ['Ugly Cap #210', '210', '#b4c496'],
    ['Bandana #212', '212', '#c5b2d1'],
    ['Space Cowboy #2748', '2748', '#e5bd9c'],
    ['3D Specs #328', '328', '#a8c7bf'],
    ['Beige Half Cut #1497', '1497', '#e4c17d'],
    ['Mutation Wild', 'wild', '#553e5b'],
    ['Maw Wild', 'maw', '#54405f'],
    ['Portal Arrow', 'arrow', '#54405f'],
    ['Portal Scatter', 'scatter', '#54405f'],
  ];
  const artPath = '/arcade/maw/reactor/';
  const opening = [
    [0, 2, 1, 3],
    [3, 1, 5, 2],
    [1, 4, 0, 2],
    [5, 0, 3, 1],
    [4, 3, 2, 0],
  ];
  const format = (value) =>
    value.toLocaleString('en-US', { maximumFractionDigits: 3 });
  const credits = (cents) => format(cents / 100);
  const stakeOptions = [5, 10, 25, 50, 100, 250];
  const autoOptions = [10, 20, 50, 100];

  window.UglyDexMawMountCabinet = function (host, pilot, presentation = {}) {
    const practice = presentation.practice;
    const creditLabel = pilot ? 'CHARM credits' : 'credits';
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    const template = document.createElement('template');
    template.innerHTML = `
      <link rel="stylesheet" href="/arcade/maw/original.css">
      <link rel="stylesheet" href="/arcade/maw/cabinet.css">
      <link rel="stylesheet" href="/arcade/maw/reactor.css">
      <div class="maw-root nudge reactor" data-mode="${pilot ? 'real' : 'practice'}">
        <div class="reactor-set" aria-hidden="true">
          <div class="reactor-lab"></div>
          <div class="reactor-frenzy"></div>
          <div class="reactor-breath"></div>
        </div>
        <nav class="mawtools" aria-label="Maw navigation">
          <span>Ugly Labs · Maw reactor</span>
          <div class="reactor-tools">
            <details class="reactor-audio">
              <summary>Audio</summary>
              <div>
                <button type="button" id="sound" aria-label="Maw sound effects" aria-pressed="false">Effects off</button>
                <label for="effectsLevel">Effects volume</label>
                <input id="effectsLevel" type="range" min="0" max="100" value="65">
              </div>
            </details>
            <button type="button" id="fullscreen" aria-pressed="false" hidden>Fullscreen</button>
          </div>
        </nav>
        <header class="scene">
          <div class="scenecontent">
            <div class="eyebrow peach">${pilot ? 'Real Credits' : 'PRACTICE'}</div>
            <h1><span id="modeLead">ENTER THE</span><em id="modeTitle">MAW</em></h1>
          </div>
        </header>
        <section class="cabinet" aria-label="The Maw Machine">
          <div class="marquee">
            <span class="lamps" aria-hidden="true"><i></i><i></i><i></i></span>
            <strong id="marquee">REACTOR ONLINE</strong>
            <span class="lamps" aria-hidden="true"><i></i><i></i><i></i></span>
          </div>
          <div class="stats nudge-meters" aria-label="${pilot ? 'CHARM-backed credits' : 'Practice Credits'}">
            <div><span>Balance</span><strong id="balance">1,000</strong></div>
            <div><span>Bet</span><strong id="stake">25</strong></div>
            <div class="win-meter"><span>Round payout</span><strong id="total">0</strong></div>
          </div>
          <div class="maw-featurebar">
            <span id="featureLabel">Portals <b id="portals">0 / 3</b></span>
            <span id="bonusMeter" hidden>Free spins <b id="freeLeft">0</b> · Bonus <b id="bonusMultiplier">1×</b></span>
            <span id="bonusPaid" hidden>Bonus payout <b id="bonusTotal">0</b></span>
            <div class="reactor-ladder">
              <span>Cascade multiplier</span>
              <div class="maw-ladder" id="ladder" aria-label="Cascade multiplier ladder"></div>
            </div>
          </div>
          <div class="playfield">
            <div class="maw-window" aria-hidden="true"></div>
            <div class="reelbox" id="board" role="img" aria-label="Five reels, four rows"></div>
            <div id="effect" class="nudge-effect" aria-hidden="true" hidden>
              <img id="effectArt" src="${artPath}maw.webp" alt="">
              <strong id="effectText"></strong>
              <span id="effectDetail"></span>
            </div>
            <div id="bigWin" class="maw-big-win" aria-hidden="true" hidden>
              <div class="maw-big-win-card">
                <img src="${artPath}maw.webp" alt="">
                <span id="bigWinTitle"></span>
                <strong id="bigWinAmount"></strong>
                <small id="bigWinMultiple"></small>
              </div>
            </div>
          </div>
          <div class="nudge-payout">
            <div class="nudge-result"><span>Last hit <b id="last">0</b></span><span id="stageDetail"></span></div>
            <div class="nudge-line-review" hidden id="winReview">
              <button type="button" id="previousWin" aria-label="Previous winning group">‹</button>
              <span id="winDetail"></span>
              <button type="button" id="nextWin" aria-label="Next winning group">›</button>
            </div>
          </div>
          <div class="console">
            <div class="reactor-status">
              <div class="ticker" id="status" role="status">Loading the Maw…</div>
              <button type="button" id="skip" hidden>Skip animation</button>
            </div>
            <div class="controlrow">
              <div class="maw-bet-stepper">
                <button type="button" id="betDown" aria-label="Decrease bet" disabled>−</button>
                <label class="nudge-stake" for="bet">Bet size <select id="bet" disabled></select></label>
                <button type="button" id="betUp" aria-label="Increase bet" disabled>+</button>
              </div>
              <button type="button" id="spin" disabled><span>↻ <span id="spinText">SPIN</span></span><small id="spinCost">25 credits</small></button>
            </div>
            <div class="maw-feature-controls">
              <label class="maw-boost">
                <input type="checkbox" id="portalBoost" disabled>
                <span><strong>Portal Boost</strong><small id="boostPrice">More Portal Scatters</small></span>
              </label>
              <button type="button" id="buyBonus" disabled>
                <strong>Buy Feeding Frenzy</strong><small id="buyPrice"></small>
              </button>
              <div class="maw-auto">
                <label for="autoCount">Auto-spins</label>
                <select id="autoCount" disabled>${autoOptions.map((count) => '<option value="' + count + '">' + count + '</option>').join('')}</select>
                <button type="button" id="autoSpin" disabled>Start</button>
              </div>
            </div>
          </div>
        </section>
        <details class="guide nudge-rules">
          <summary>Rules &amp; paytable</summary>
          <p id="baseRules"></p>
          <p id="nudgeRules"></p>
          <p id="bonusRules"></p>
          <p id="optionRules"></p>
          ${practice ? '<p>Practice wallets settle in eighths of a Credit. Smaller fractions from Maw wins accumulate between spins until they can be credited.</p>' : ''}
          <table><thead id="payHead"></thead><tbody id="pay"></tbody></table>
        </details>
        <footer><span>${pilot ? '1 CHARM credit = 1 CHARM. This balance is settled and saved by UglyDex.' : practice ? 'Shared Practice wallet · Your credits carry between cabinets.' : 'Session practice credits reset when you leave the cabinet.'}</span></footer>
        <dialog id="frenzyDialog" class="maw-frenzy-dialog" aria-labelledby="frenzyTitle" aria-describedby="frenzyDetail">
          <div class="maw-frenzy-card">
            <img id="frenzyArt" src="${artPath}scatter.webp" alt="">
            <h2 id="frenzyTitle"></h2>
            <p id="frenzyDetail"></p>
            <div id="frenzyResults" hidden>
              <span>Frenzy payout</span>
              <strong id="frenzyAward"></strong>
              <dl>
                <div><dt>Round payout</dt><dd id="frenzyRound"></dd></div>
                <div><dt>Cost</dt><dd id="frenzyCost"></dd></div>
                <div><dt>Net</dt><dd id="frenzyNet"></dd></div>
              </dl>
            </div>
            <button type="button" class="dialogbtn" id="frenzyAction" autofocus></button>
          </div>
        </dialog>
        <dialog id="buyDialog" aria-labelledby="buyTitle">
          <h2 id="buyTitle">Enter Feeding Frenzy?</h2>
          <p id="buySummary"></p>
          <div class="maw-buy-actions">
            <button type="button" class="dialogbtn" id="cancelBonus" autofocus>Cancel</button>
            <button type="button" class="dialogbtn" id="confirmBonus"></button>
          </div>
        </dialog>
      </div>`;
    root.replaceChildren(template.content.cloneNode(true));
    const $ = (id) => root.getElementById(id);
    const lifetime = new AbortController();
    const cabinet = root.querySelector('.cabinet');
    const reactor = root.querySelector('.reactor');
    const betPicker = $('bet');
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let disposed = false;
    let timer;
    let finishPause;
    let audio;
    let hum;
    let effectsVolume = 0.65;
    let skipAnimation = false;
    let bonusStartTotal = 0;
    let frenzyPlayed = false;
    let engine;
    let ladderNodes = [];
    let busy = false;
    let balance =
      pilot?.balanceUnits ?? (practice ? practice.balance * 100 : 100_000);
    let practiceRevision = practice?.revision;
    let wallet = pilot;
    let roundNeedsReload = false;
    let results = [];
    let resultIndex = -1;
    let portalUnlocked = false;
    let displayedStep = -1;
    let autoActive = false;
    let autoRemaining = 0;
    let autoTimer;
    $('balance').textContent = credits(balance);
    presentation.onBalance?.(balance / 100);
    for (const bet of stakeOptions) {
      const option = document.createElement('option');
      option.value = bet;
      option.textContent = format(bet);
      option.selected = bet === (pilot ? stakeOptions[0] : 25);
      betPicker.append(option);
    }

    const message = (text) => {
      $('status').textContent = text;
    };
    const pause = (ms) =>
      new Promise((resolve) => {
        finishPause = resolve;
        timer = window.setTimeout(
          () => {
            finishPause = undefined;
            resolve(true);
          },
          skipAnimation ? 0 : ms,
        );
      });

    function tile({ id, mult }) {
      const [name, file, background] = symbols[id];
      const node = document.createElement('div');
      const image = new Image();
      node.className = 'tile';
      node.dataset.symbol = file;
      node.style.setProperty('--bg', background);
      image.src = artPath + (file === 'arrow' ? 'scatter' : file) + '.webp';
      image.onerror = () => {
        image.onerror = null;
        image.src =
          '/arcade/' + (file === 'arrow' ? 'scatter' : file) + '.webp';
      };
      image.alt = name;
      node.append(image);
      if (id === 4) node.classList.add('legend');
      if (id >= engine?.WILD) node.classList.add('special');
      if (id === engine?.PORTAL) node.classList.add('portal-scatter');
      if (id === engine?.GOLD || id === engine?.ARROW) {
        const badge = document.createElement('span');
        badge.className = 'nudge-badge';
        badge.textContent = id === engine?.GOLD ? mult + '×' : '↑';
        node.classList.add(id === engine?.GOLD ? 'nudge-wild' : 'nudge-arrow');
        node.append(badge);
      }
      return node;
    }

    const reels = opening.map((column) => {
      const reel = document.createElement('div');
      reel.className = 'reel';
      reel.append(...column.map((id) => tile({ id: id % 5 })));
      return reel;
    });
    $('board').append(...reels);

    const fullscreen = $('fullscreen');
    if (document.fullscreenEnabled && reactor.requestFullscreen) {
      fullscreen.hidden = false;
      fullscreen.onclick = async () => {
        try {
          if (root.fullscreenElement === reactor)
            await document.exitFullscreen();
          else await reactor.requestFullscreen();
        } catch {
          message('Fullscreen is unavailable on this device.');
        }
      };
      document.addEventListener(
        'fullscreenchange',
        () => {
          const active = root.fullscreenElement === reactor;
          fullscreen.setAttribute('aria-pressed', String(active));
          fullscreen.textContent = active ? 'Exit fullscreen' : 'Fullscreen';
        },
        { signal: lifetime.signal },
      );
    }
    $('skip').onclick = () => {
      skipAnimation = true;
      reactor.classList.add('skip-motion');
      $('skip').hidden = true;
      window.clearTimeout(timer);
      const resume = finishPause;
      finishPause = undefined;
      resume?.(true);
    };
    $('effectsLevel').oninput = () => {
      effectsVolume = Number($('effectsLevel').value) / 100;
      hum?.gain.setTargetAtTime(effectsVolume * 0.008, audio.currentTime, 0.08);
    };
    function updateSoundButton() {
      const active = audio?.state === 'running';
      $('sound').setAttribute('aria-pressed', String(active));
      $('sound').textContent = active ? 'Effects on' : 'Effects off';
    }
    function startReactorHum() {
      hum = audio.createGain();
      hum.gain.value = effectsVolume * 0.008;
      hum.connect(audio.destination);
      for (const frequency of [47, 49.5]) {
        const coil = audio.createOscillator();
        coil.type = 'sine';
        coil.frequency.value = frequency;
        coil.connect(hum);
        coil.start();
      }
    }
    $('sound').onclick = async () => {
      const button = $('sound');
      if (presentation.soundAllowed && !presentation.soundAllowed()) return;
      button.disabled = true;
      try {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) throw Error('Audio unavailable');
        if (!audio) {
          audio = new Context();
          startReactorHum();
        }
        if (button.getAttribute('aria-pressed') === 'true') {
          await audio.suspend();
        } else {
          await audio.resume();
        }
        updateSoundButton();
      } catch {
        updateSoundButton();
      } finally {
        button.disabled = false;
      }
    };

    if (presentation.soundAllowed) {
      window.addEventListener(
        'ugly-arcade-sound-change',
        () => {
          if (!presentation.soundAllowed() && audio?.state === 'running') {
            void audio
              .suspend()
              .then(updateSoundButton)
              .catch(() => {});
          }
        },
        { signal: lifetime.signal },
      );
    }

    function tone(hz, seconds, wave, endPitch = hz, delay = 0) {
      if (
        audio?.state !== 'running' ||
        presentation.soundAllowed?.() === false ||
        skipAnimation ||
        effectsVolume === 0
      )
        return;
      const start = audio.currentTime + delay;
      const oscillator = audio.createOscillator();
      const volume = audio.createGain();
      oscillator.type = wave;
      oscillator.frequency.setValueAtTime(hz, start);
      oscillator.frequency.exponentialRampToValueAtTime(
        endPitch,
        start + seconds,
      );
      volume.gain.setValueAtTime(0.0001, start);
      volume.gain.exponentialRampToValueAtTime(
        0.1 * effectsVolume,
        start + 0.009,
      );
      volume.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
      oscillator.connect(volume).connect(audio.destination);
      oscillator.start(start);
      oscillator.stop(start + seconds);
    }

    async function roll(board, reduced) {
      // Only the server-provided board survives the reel landing transition.
      for (const [column, reel] of reels.entries()) {
        reel.classList.remove('mutated');
        reel.classList.add('rolling');
        if (reduced || skipAnimation) continue;
        const strip = document.createElement('div');
        strip.className = 'rolling-strip';
        strip.setAttribute('aria-hidden', 'true');
        const preview = opening[column].map((id) => id % 5);
        strip.append(...[...preview, ...preview].map((id) => tile({ id })));
        reel.append(strip);
      }
      tone(185, 0.2, 'sine', 370);
      if (!(await pause(reduced ? 40 : 350))) return false;
      const marquee = $('marquee');
      const originalMarquee = marquee.textContent;
      const originalStatus = $('status').textContent;
      let portals = 0;
      let heldReels = 0;
      let anticipation = false;
      try {
        for (const [column, reel] of reels.entries()) {
          if (portals === 2 && !reduced && !skipAnimation) {
            if (!anticipation) {
              anticipation = true;
              reactor.classList.add('portal-anticipation');
              marquee.textContent = 'ONE PORTAL TO GO';
              message('Two Portal Scatters · One more triggers free spins');
              for (const pendingReel of reels.slice(column)) {
                const [travel] = pendingReel
                  .querySelector('.rolling-strip')
                  .getAnimations();
                travel?.updatePlaybackRate?.(0.55);
              }
            }
            reel.classList.add('portal-pending');
            tone(105 + 35 * heldReels, 0.44, 'triangle', 275 + 65 * heldReels);
            if (!(await pause(850 + 200 * heldReels))) return false;
            heldReels++;
          }
          reel.replaceChildren(...board[column].map(tile));
          reel.classList.remove('rolling', 'portal-pending');
          portals += board[column].filter(
            ({ id }) => id === engine.PORTAL,
          ).length;
          $('portals').textContent = Math.min(portals, 3) + ' / 3';
          if (!reduced && !skipAnimation) {
            for (const cell of reel.children) cell.classList.add('reel-landed');
          }
          tone(415, 0.06, 'triangle', 290);
          if (anticipation && (portals >= 3 || column === reels.length - 1)) {
            anticipation = false;
            reactor.classList.remove('portal-anticipation');
            for (const pendingReel of reels.slice(column + 1)) {
              const [travel] = pendingReel
                .querySelector('.rolling-strip')
                .getAnimations();
              travel?.updatePlaybackRate?.(1);
            }
            if (!skipAnimation) {
              const landedThird = portals >= 3;
              marquee.textContent = landedThird
                ? 'THIRD PORTAL LANDED'
                : 'TWO PORTALS LANDED';
              reactor.classList.toggle('portal-landed', landedThird);
              tone(
                landedThird ? 340 : 180,
                0.27,
                'triangle',
                landedThird ? 780 : 100,
              );
              if (!(await pause(landedThird ? 470 : 280))) return false;
            }
            reactor.classList.remove('portal-landed');
            marquee.textContent = originalMarquee;
            message(originalStatus);
          }
          if (!(await pause(reduced ? 10 : 115))) return false;
        }
        return true;
      } finally {
        reactor.classList.remove('portal-anticipation', 'portal-landed');
        for (const reel of reels) reel.classList.remove('portal-pending');
        marquee.textContent = originalMarquee;
      }
    }

    function displayBoard(board) {
      board.forEach((column, x) =>
        reels[x].replaceChildren(...column.map(tile)),
      );
    }

    function caption(frame) {
      const base = frame.freeSpin ? 'Free spin ' + frame.freeSpin : 'Base spin';
      if (frame.phase === 'nudge') return base + ' · Nudge ' + frame.nudge;
      if (frame.chain) return base + ' · Cascade ' + frame.chain;
      return base;
    }

    function showLadder(mult) {
      ladderNodes.forEach((node, i) => {
        const current = engine.ladder[i] === mult;
        node.classList.toggle('current', current);
        node.classList.toggle('charged', engine.ladder[i] < mult);
        if (current) node.setAttribute('aria-current', 'step');
        else node.removeAttribute('aria-current');
      });
    }

    function showGroup(index, matchingCells = []) {
      resultIndex = index;
      for (const reel of reels) {
        for (const cell of reel.children)
          cell.classList.remove('win', 'group-win');
      }
      const current = results[index];
      $('winReview').hidden = !current;
      if (!current) return;
      const { cells, id, mult, payout, step, frame, bet } = current;
      if (step !== displayedStep) {
        displayBoard(frame.board);
        describeBoard(frame.board);
        displayedStep = step;
      }
      if (!busy) {
        $('stageDetail').textContent = 'Review · ' + caption(frame);
        $('last').textContent = credits(Math.round(frame.amount * 100) * bet);
        showLadder(frame.cascadeMult);
      }
      for (const [x, y] of matchingCells)
        reels[x].children[y].classList.add('group-win');
      for (const [x, y] of cells) reels[x].children[y].classList.add('win');
      $('winDetail').textContent =
        caption(frame) +
        ' · ' +
        cells.length +
        ' × ' +
        symbols[id][0] +
        (mult > 1 ? ' · ' + format(mult) + '×' : '') +
        ' · +' +
        credits(payout);
      refreshReview();
    }

    function refreshReview() {
      const locked = busy || autoActive;
      $('previousWin').disabled =
        locked || resultIndex < 0 || results.length < 2;
      $('nextWin').disabled =
        locked ||
        results.length === 0 ||
        (resultIndex >= 0 && results.length < 2);
    }

    $('previousWin').onclick = () =>
      showGroup((resultIndex + results.length - 1) % results.length);
    $('nextWin').onclick = () => showGroup((resultIndex + 1) % results.length);
    function describeBoard(board) {
      $('board').setAttribute(
        'aria-label',
        board
          .map(
            (column, index) =>
              'Reel ' +
              (index + 1) +
              ': ' +
              column
                .map(
                  ({ id, mult }) =>
                    symbols[id][0] +
                    (id === engine.GOLD ? ' ' + mult + '×' : ''),
                )
                .join(', '),
          )
          .join('. '),
      );
    }

    function paint(frame, step, bet) {
      displayedStep = step;
      describeBoard(frame.board);
      let remaining = Math.round(frame.amount * 100) * bet;
      let best = -1;
      for (const win of frame.wins) {
        const payout = Math.min(remaining, Math.round(win.amount * 100) * bet);
        remaining -= payout;
        if (!payout) continue;
        results.push({ ...win, payout, step, frame, bet });
        if (best === -1 || payout > results[best].payout)
          best = results.length - 1;
      }
      $('total').textContent = credits(Math.round(frame.total * 100) * bet);
      $('last').textContent = credits(Math.round(frame.amount * 100) * bet);
      $('stageDetail').textContent = caption(frame);
      if (frame.openedPortal) portalUnlocked = true;
      $('portals').textContent = portalUnlocked
        ? 'READY'
        : frame.portals + ' / 3';
      if (frame.freeSpin) {
        $('freeLeft').textContent = frame.freeRemaining;
        $('bonusTotal').textContent = credits(
          Math.max(0, Math.round((frame.total - bonusStartTotal) * 100)) * bet,
        );
        $('bonusMultiplier').textContent = frame.bonusMult + '×';
      }
      showLadder(frame.cascadeMult);
      if (best >= 0) cabinet.classList.add('has-win');
      showGroup(
        best,
        frame.wins.flatMap(({ cells }) => cells),
      );
    }
    async function reveal(title, detail, effect, reduced) {
      const layer = $('effect');
      $('effectText').textContent = title;
      $('effectDetail').textContent = detail;
      $('effectArt').src =
        artPath +
        (effect === 'portal'
          ? 'scatter.webp'
          : effect === 'mutation'
            ? 'wild.webp'
            : 'maw.webp');
      layer.dataset.scene = effect;
      layer.hidden = false;
      tone(98, 0.3, 'triangle', 62);
      tone(effect === 'portal' ? 698 : 523, 0.24, 'sine', 784, 0.08);
      const active = await pause(reduced ? 300 : 820);
      layer.hidden = true;
      return active;
    }

    async function tumble(frame, reduced) {
      showGroup(-1);
      for (const reel of reels) reel.classList.remove('mutated');
      message('Winning Squigs clear · New symbols drop in');
      tone(145, 0.2, 'triangle', 61);
      tone(480, 0.15, 'sine', 690, 0.06);
      if (!reduced) {
        const cleared = new Set(frame.cleared.map((cell) => cell.join(',')));
        for (const [x, y] of frame.cleared)
          reels[x].children[y].classList.add('clearing');
        if (!(await pause(320))) return false;
        for (const [x, reel] of reels.entries()) {
          let drop = 0;
          for (let y = reel.children.length - 1; y >= 0; y--) {
            if (cleared.has([x, y].join(','))) {
              drop++;
            } else if (drop) {
              const tile = reel.children[y];
              tile.style.setProperty('--cascade-drop', String(drop));
              tile.classList.add('falling');
            }
          }
        }
        if (!(await pause(280))) return false;
      }
      displayBoard(frame.board);
      if (!reduced) {
        const incoming = reels.map(() => 0);
        for (const [x] of frame.cleared) incoming[x]++;
        for (const [x, count] of incoming.entries()) {
          for (let y = 0; y < count; y++)
            reels[x].children[y].classList.add('landing');
        }
        if (!(await pause(200))) return false;
      }
      return true;
    }

    async function nudge(previous, frame, reduced) {
      showGroup(-1);
      message('Symbols clear · Maw Wilds drop one row');
      if (!reduced) {
        previous.board.forEach((column, x) => {
          column.forEach(({ id }, y) => {
            reels[x].children[y].classList.add(
              id === engine.GOLD && y < column.length - 1
                ? 'held-wild'
                : 'clearing',
            );
          });
        });
        if (!(await pause(320))) return false;
        for (const reel of reels) {
          for (const held of reel.querySelectorAll('.held-wild'))
            held.classList.add('nudging');
        }
      }
      tone(262, 0.2, 'triangle', 175);
      if (!(await pause(reduced ? 80 : 330))) return false;
      displayBoard(frame.beforePortal ?? frame.board);
      if (!reduced) {
        for (const [x, reel] of reels.entries()) {
          for (const [y, cell] of [...reel.children].entries()) {
            if (previous.board[x][y - 1]?.id !== engine.GOLD)
              cell.classList.add('landing');
          }
        }
        if (!(await pause(240))) return false;
      }
      if (!frame.beforePortal) return true;

      message('Portal Arrow · Maw Wilds rise to the top');
      if (!reduced) {
        frame.beforePortal.forEach((column, x) => {
          let wildRow = 0;
          column.forEach(({ id }, y) => {
            if (id !== engine.GOLD) return;
            const cell = reels[x].children[y];
            cell.style.setProperty('--portal-shift', String(wildRow++ - y));
            cell.classList.add('portal-lift');
          });
        });
      }
      if (
        !(await reveal(
          'PORTAL RESET',
          'Maw Wilds return to the top',
          'portal',
          reduced,
        ))
      )
        return false;
      displayBoard(frame.board);
      return true;
    }

    async function feedingFrenzy(frame, reduced) {
      const reel = reels[frame.feastReel];
      reel.classList.add('feast');
      message('Feeding Frenzy · The Maw devours reel ' + (frame.feastReel + 1));
      tone(73, 0.48, 'triangle', 37);
      if (
        !(await reveal(
          'REEL DEVOURED',
          'Reel ' + (frame.feastReel + 1) + ' turns into four Mutation Wilds',
          'mutation',
          reduced,
        ))
      )
        return false;
      reel.replaceChildren(...frame.board[frame.feastReel].map(tile));
      reel.classList.remove('feast');
      reel.classList.add('mutated');
      message('Feeding Frenzy · Four Mutation Wilds');
      tone(392, 0.26, 'triangle', 587);
      return pause(reduced ? 120 : 380);
    }

    async function playRound(round, bet) {
      const openingFreeSpins = round.initialFreeSpins ?? engine.bonusSpins;
      for (const [step, frame] of round.frames.entries()) {
        const reduced = reducedMotion.matches || skipAnimation;
        const previous = round.frames[step - 1];
        const next = round.frames[step + 1];
        if (frame.phase === 'cascade') {
          if (!(await tumble(frame, reduced))) return false;
        } else if (frame.phase === 'nudge') {
          if (frame.nudge === 1) {
            cabinet.classList.add('nudge-active');
            $('marquee').textContent = 'MAW NUDGE';
            message('Two Maw Wilds · Automatic nudges');
            if (
              !(await reveal(
                'MAW NUDGE',
                'Two Maw Wilds trigger free nudges',
                'nudge',
                reduced,
              ))
            )
              return false;
          }
          if (!(await nudge(previous, frame, reduced))) return false;
        } else {
          showGroup(-1);
          cabinet.classList.remove('nudge-active');
          if (frame.freeSpin === 1) {
            stopAuto();
            frenzyPlayed = true;
            reactor.classList.add('frenzy-active');
            $('modeLead').textContent = 'FEEDING';
            $('modeTitle').textContent = 'FRENZY';
            bonusStartTotal = previous?.total ?? 0;
            $('bonusPaid').hidden = false;
            $('featureLabel').hidden = true;
            $('bonusMeter').hidden = false;
            $('freeLeft').textContent = openingFreeSpins;
            message(
              (round.boughtBonus
                ? 'Feeding Frenzy purchased'
                : 'Portals opened') +
                ' · ' +
                openingFreeSpins +
                ' free spins',
            );
            $('marquee').textContent = 'FEEDING FRENZY';
            if (!(await showFrenzy('start', round, bet))) return false;
          }
          $('marquee').textContent = frame.freeSpin
            ? 'FEEDING FRENZY'
            : 'REACTOR ONLINE';
          message(
            frame.freeSpin
              ? 'Free spin ' +
                  frame.freeSpin +
                  ' · ' +
                  frame.bonusMult +
                  '× bonus'
              : 'Reels in motion…',
          );
          if (!(await roll(frame.rollBoard ?? frame.board, reduced)))
            return false;
          if (
            frame.feastReel !== null &&
            !(await feedingFrenzy(frame, reduced))
          )
            return false;
        }
        paint(frame, step, bet);
        if (
          (frame.openedPortal || frame.initialSpinIncrease > 0) &&
          round.feature &&
          !(await reveal(
            frame.openedPortal
              ? 'FRENZY UNLOCKED'
              : '+' + frame.initialSpinIncrease + ' FREE SPINS',
            frame.portals + ' Portals opened Feeding Frenzy',
            'portal',
            reduced,
          ))
        )
          return false;
        message(
          caption(frame) +
            (frame.amount
              ? ' · +' +
                credits(Math.round(frame.amount * 100) * bet) +
                ' credits'
              : ' · No match') +
            (frame.openedPortal ? ' · Feeding Frenzy unlocked' : ''),
        );
        if (frame.extraFreeSpins > 0) {
          message(
            'Frenzy retrigger · +' + frame.extraFreeSpins + ' free spins',
          );
          if (
            !(await reveal(
              '+' + frame.extraFreeSpins + ' FREE SPINS',
              frame.portals +
                ' Portals · ' +
                frame.freeRemaining +
                ' spins left',
              'portal',
              reduced,
            ))
          )
            return false;
        }
        if (frame.freeSpin && frame.nextMultiplier > frame.bonusMult) {
          $('bonusMultiplier').textContent = frame.nextMultiplier + '×';
          message(
            'Feeding Frenzy multiplier rose to ' + frame.nextMultiplier + '×',
          );
          tone(392, 0.18, 'triangle', 587);
          if (
            !(await reveal(
              frame.nextMultiplier + '× BONUS',
              'Frenzy multiplier increased',
              'multiplier',
              reduced,
            ))
          )
            return false;
        }
        if (next && !(await pause(reduced ? 85 : frame.amount ? 520 : 240)))
          return false;
      }
      return true;
    }

    const selectedBet = () => Number(betPicker.value);
    const spinOptions = () => ({ portalBoost: $('portalBoost').checked });

    function canCover(bet, cost) {
      return (
        !wallet ||
        wallet.treasuryTopUp ||
        wallet.availableBackingUnits + cost >= engine.winCap * bet * 100
      );
    }

    const pilotCapLabel = (bet) =>
      pilot ? ' · Max win ' + credits(engine.winCap * bet * 100) : '';

    function refreshBet() {
      if (!engine || disposed) return;
      const bet = selectedBet();
      const index = stakeOptions.indexOf(bet);
      const spinCost = engine.roundCost(bet, spinOptions());
      const buyCost = engine.roundCost(bet, { buyBonus: true });
      const short = balance < spinCost || !canCover(bet, spinCost);
      const locked = busy || autoActive || roundNeedsReload;
      $('spin').disabled = locked || short;
      betPicker.disabled =
        $('portalBoost').disabled =
        $('autoCount').disabled =
          locked;
      $('betDown').disabled = locked || index <= 0;
      $('betUp').disabled = locked || index >= stakeOptions.length - 1;
      $('buyBonus').disabled =
        locked || balance < buyCost || !canCover(bet, buyCost);
      $('autoSpin').disabled =
        !autoActive && (busy || short || document.hidden || roundNeedsReload);
      $('autoSpin').textContent = autoActive
        ? 'Stop · ' + autoRemaining + ' left'
        : 'Start';
      refreshReview();
      if (!busy) {
        $('stake').textContent = format(bet);
        $('spinCost').textContent =
          credits(spinCost) + ' ' + creditLabel + pilotCapLabel(bet);
      }
      $('boostPrice').textContent =
        '+' +
        credits(bet * engine.portalBoostPercent) +
        ' credits · More Portals';
      $('buyPrice').textContent =
        credits(buyCost) +
        ' ' +
        creditLabel +
        ' · ' +
        engine.bonusSpins +
        ' free spins' +
        pilotCapLabel(bet);
      if (busy || roundNeedsReload) return;
      if (balance < stakeOptions[0] * 100)
        message(
          pilot
            ? 'You need at least 5 CHARM credits to spin.'
            : 'Insufficient Practice Credits for this wager.',
        );
      else if (balance < spinCost)
        message('Lower the bet or turn off Portal Boost to fit your balance.');
      else if (short)
        message('The CHARM payout reserve cannot cover this bet.');
    }

    function stepBet(direction) {
      const index = stakeOptions.indexOf(selectedBet()) + direction;
      if (!busy && !autoActive && stakeOptions[index]) {
        betPicker.value = String(stakeOptions[index]);
        refreshBet();
      }
    }
    betPicker.onchange = refreshBet;
    $('portalBoost').onchange = refreshBet;
    $('betDown').onclick = () => stepBet(-1);
    $('betUp').onclick = () => stepBet(1);

    function stopAuto() {
      window.clearTimeout(autoTimer);
      autoActive = false;
      autoRemaining = 0;
      refreshBet();
    }

    async function advanceAuto() {
      if (!autoActive || disposed || document.hidden || autoRemaining < 1) {
        stopAuto();
        return;
      }
      autoRemaining--;
      if (await playBet(false)) {
        if (autoActive && autoRemaining) {
          autoTimer = window.setTimeout(advanceAuto, 450);
          return;
        }
      }
      stopAuto();
    }

    $('autoSpin').onclick = () => {
      if (autoActive) {
        stopAuto();
        return;
      }
      const count = Number($('autoCount').value);
      if ($('autoSpin').disabled || !autoOptions.includes(count)) return;
      autoActive = true;
      autoRemaining = count;
      void advanceAuto();
    };
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) stopAuto();
        else refreshBet();
      },
      { signal: lifetime.signal },
    );

    const buyDialog = $('buyDialog');
    $('buyBonus').onclick = () => {
      if ($('buyBonus').disabled || buyDialog.open) return;
      const bet = selectedBet();
      const price = engine.roundCost(bet, { buyBonus: true });
      $('buySummary').textContent =
        engine.bonusSpins +
        ' Feeding Frenzy spins at a ' +
        format(bet) +
        '-credit bet.' +
        pilotCapLabel(bet);
      $('confirmBonus').textContent =
        'Buy for ' + credits(price) + ' ' + creditLabel;
      buyDialog.showModal();
    };
    $('cancelBonus').onclick = () => buyDialog.close();
    $('confirmBonus').onclick = () => {
      if (!buyDialog.open) return;
      buyDialog.close();
      void playBet(true);
    };

    const frenzyDialog = $('frenzyDialog');
    frenzyDialog.addEventListener('cancel', (event) => event.preventDefault());

    function showFrenzy(stage, round, bet, win = 0, cost = 0) {
      const ending = stage === 'result';
      const openingFreeSpins = round.initialFreeSpins ?? engine.bonusSpins;
      const button = $('frenzyAction');
      frenzyDialog.dataset.stage = stage;
      $('frenzyArt').src = artPath + (ending ? 'maw.webp' : 'scatter.webp');
      $('frenzyTitle').textContent = ending
        ? 'Feeding Frenzy complete'
        : 'Feeding Frenzy';
      $('frenzyDetail').textContent = ending
        ? round.frames.at(-1).freeSpin +
          ' free spins played' +
          (round.capped ? ' · Win cap reached' : '')
        : (round.boughtBonus
            ? 'Bonus buy'
            : openingFreeSpins - engine.bonusSpins + 3 + ' Portals opened') +
          ' · ' +
          openingFreeSpins +
          ' free spins. The Maw devours an entire reel on the first spin.';
      $('frenzyResults').hidden = !ending;
      if (ending) {
        const frenzyWin = Math.max(
          0,
          win - Math.round(bonusStartTotal * 100) * bet,
        );
        $('frenzyAward').textContent = credits(frenzyWin) + ' credits';
        $('frenzyRound').textContent = credits(win);
        $('frenzyCost').textContent = credits(cost);
        $('frenzyNet').textContent =
          (win > cost ? '+' : '') + credits(win - cost);
      }
      button.textContent = ending ? 'Continue' : 'Start Frenzy';
      if (ending) {
        tone(330, 0.3, 'triangle', 660);
        tone(660, 0.38, 'triangle', 880, 0.09);
        tone(880, 0.5, 'sine', 1047, 0.18);
      } else {
        tone(80, 0.45, 'triangle', 43);
        tone(392, 0.35, 'sine', 784, 0.12);
      }
      return new Promise((resolve) => {
        const dismiss = () => finish(true);
        const abort = () => finish(false);
        function finish(continueRound) {
          button.removeEventListener('click', dismiss);
          lifetime.signal.removeEventListener('abort', abort);
          if (frenzyDialog.open) frenzyDialog.close();
          resolve(continueRound);
        }
        if (disposed) {
          resolve(false);
          return;
        }
        frenzyDialog.showModal();
        button.focus();
        button.addEventListener('click', dismiss);
        lifetime.signal.addEventListener('abort', abort, { once: true });
      });
    }

    async function showResult(win, bet, cost) {
      const multiple = win / (bet * 100);
      const title =
        multiple >= 100 ? 'EPIC WIN' : multiple >= 25 ? 'MEGA WIN' : 'BIG WIN';
      const layer = $('bigWin');
      layer.dataset.tier = title.split(' ')[0].toLowerCase();
      $('bigWinTitle').textContent = title;
      $('bigWinAmount').textContent = credits(win) + ' payout';
      $('bigWinMultiple').textContent =
        (pilot ? 'Real Credits' : 'Practice Credits') +
        ' · Cost ' +
        credits(cost) +
        ' · Net ' +
        (win > cost ? '+' : '') +
        credits(win - cost);
      layer.hidden = false;
      if (win > cost) {
        tone(330, 0.3, 'triangle', 660);
        tone(660, 0.38, 'triangle', 880, 0.09);
        tone(880, 0.5, 'sine', 1047, 0.18);
      }
      await pause(reducedMotion.matches ? 700 : 1800);
      layer.hidden = true;
    }

    async function requestServerRound(bet, options, cost) {
      const body = JSON.stringify({
        ...(practice && { kind: 'MAW_ROUND' }),
        requestId: crypto.randomUUID(),
        revision: practice ? practiceRevision : wallet.revision,
        bet,
        portalBoost: options.portalBoost === true,
        buyBonus: options.buyBonus === true,
      });
      // A lost response can replay this request ID. A new ID would be a new
      // stake and must only come from the next explicit round.
      for (let attempt = 0; attempt < 2 && !disposed; attempt++) {
        try {
          const res = await fetch(
            practice ? '/api/arcade/practice/wallet' : '/api/arcade/maw/charm',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body,
              signal: AbortSignal.any([
                lifetime.signal,
                AbortSignal.timeout(8000),
              ]),
            },
          );
          if (res.status >= 400 && res.status < 500) {
            const payload = await res.json().catch(() => null);
            throw Object.assign(
              Error(
                payload?.error || 'The server could not accept this round.',
              ),
              { rejected: true },
            );
          }
          if (!res.ok) continue;
          const result = await res.json();
          const validWallet = practice
            ? result.practice === true &&
              result.nonRedeemable === true &&
              [practiceRevision + 1, practiceRevision + 2].includes(
                result.state?.revision,
              ) &&
              Number.isFinite(result.state.balance) &&
              result.state.balance >= 0
            : result.revision === wallet.revision + 1 &&
              Number.isSafeInteger(result.balanceUnits) &&
              Number.isSafeInteger(result.availableBackingUnits) &&
              result.balanceUnits === balance + result.awardUnits;
          if (
            !validWallet ||
            result.stakeUnits !== cost ||
            !Number.isSafeInteger(result.awardUnits) ||
            !Array.isArray(result.round?.frames) ||
            result.round.frames.length === 0
          )
            break;
          return result;
        } catch (error) {
          if (error?.rejected) throw error;
        }
      }
      throw Error(
        'Round confirmation was lost. Reload the cabinet to read your saved balance.',
      );
    }

    async function playBet(buyBonus) {
      const bet = selectedBet();
      if (
        busy ||
        disposed ||
        roundNeedsReload ||
        !engine ||
        !stakeOptions.includes(bet)
      )
        return false;
      const options = buyBonus ? { buyBonus: true } : spinOptions();
      const cost = engine.roundCost(bet, options);
      if (balance < cost || !canCover(bet, cost)) return false;
      busy = true;
      const before = balance;
      const previousPracticeRevision = practiceRevision;
      balance -= cost;
      $('balance').textContent = credits(balance);
      $('stake').textContent = format(bet);
      $('total').textContent = '0';
      $('last').textContent = '—';
      portalUnlocked = false;
      $('portals').textContent = '0 / 3';
      $('stageDetail').textContent = '';
      $('bonusMeter').hidden = true;
      $('bonusPaid').hidden = true;
      $('bonusTotal').textContent = '0';
      $('featureLabel').hidden = false;
      $('bonusMultiplier').textContent = '1×';
      results = [];
      showGroup(-1);
      showLadder(undefined);
      cabinet.classList.remove('has-win');
      for (const reel of reels) reel.classList.remove('mutated');
      skipAnimation = false;
      frenzyPlayed = false;
      reactor.classList.remove('frenzy-active', 'skip-motion');
      refreshBet();
      $('board').setAttribute('aria-busy', 'true');
      $('spinText').textContent = buyBonus ? 'BONUS' : 'SPINNING';
      $('spinCost').textContent = 'Spent ' + credits(cost);
      let settled;
      try {
        if (pilot || practice) {
          message(
            pilot
              ? 'Settling the CHARM round…'
              : 'Settling the Practice round…',
          );
          settled = await requestServerRound(bet, options, cost);
          if (disposed) return false;
          if (pilot) wallet = settled;
          if (practice) practiceRevision = settled.state.revision;
        }
        const round = settled?.round ?? engine.mawRound(undefined, options);
        $('skip').hidden = false;
        if (!(await playRound(round, bet))) return false;
        const win = settled?.awardUnits ?? Math.round(round.total * 100) * bet;
        balance = practice
          ? settled.state.balance * 100
          : (settled?.balanceUnits ?? balance + win);
        $('balance').textContent = credits(balance);
        $('total').textContent = credits(win);
        presentation.onBalance?.(balance / 100);
        const complete = round.capped
          ? 'Round cap reached'
          : round.feature
            ? 'Feeding Frenzy complete'
            : 'Round complete';
        const charge = buyBonus
          ? 'Bonus cost ' + credits(cost)
          : options.portalBoost
            ? 'Boosted cost ' + credits(cost)
            : 'Bet ' + format(bet);
        message(
          complete +
            ' · ' +
            charge +
            ' · Won ' +
            credits(win) +
            (practice && settled.state.revision > previousPracticeRevision + 1
              ? ' · Practice credits refilled'
              : ''),
        );
        if (frenzyPlayed) {
          if (!(await showFrenzy('result', round, bet, win, cost)))
            return false;
        } else if (!skipAnimation && win > cost && win >= 1000 * bet) {
          await showResult(win, bet, cost);
        } else if (win > cost) {
          tone(523, 0.2, 'triangle');
          tone(784, 0.22, 'triangle', 784, 0.09);
        }
        return !disposed;
      } catch (error) {
        if (disposed) return false;
        balance = settled?.state
          ? settled.state.balance * 100
          : (settled?.balanceUnits ?? before);
        $('balance').textContent = credits(balance);
        presentation.onBalance?.(balance / 100);
        $('total').textContent = $('last').textContent = '0';
        results = [];
        showGroup(-1);
        if (pilot || practice) {
          roundNeedsReload = true;
          message(
            settled
              ? 'The round is saved. The animation stopped before it finished.'
              : error.message,
          );
        } else
          message('The spin could not finish. Your practice bet was returned.');
        return false;
      } finally {
        busy = false;
        if (!disposed) {
          for (const reel of reels) {
            reel.classList.remove('rolling', 'feast');
            reel.querySelector('.rolling-strip')?.remove();
          }
          cabinet.classList.remove('nudge-active');
          reactor.classList.remove('frenzy-active', 'skip-motion');
          $('modeLead').textContent = 'ENTER THE';
          $('modeTitle').textContent = 'MAW';
          $('skip').hidden = true;
          $('marquee').textContent = 'REACTOR ONLINE';
          $('board').removeAttribute('aria-busy');
          refreshBet();
          $('spinText').textContent = 'SPIN';
          if (frenzyPlayed && !$('spin').disabled) $('spin').focus();
          if (resultIndex === -1 && results.length) {
            $('winReview').hidden = false;
            $('winDetail').textContent =
              'Review ' +
              results.length +
              ' winning group' +
              (results.length === 1 ? '' : 's');
          }
        }
      }
    }
    $('spin').onclick = () => {
      if (!autoActive) void playBet(false);
    };

    import('./engine.js')
      .then((rules) => {
        if (disposed) return;
        $('baseRules').textContent =
          rules.matchCounts[0] +
          ' matching Squigs anywhere pay. Winning symbols clear and the survivors tumble into the gaps. Each new cascade steps up the ladder. Mutation Wilds and Maw Wilds help the group they add the most to. The biggest Maw Wild on that group applies its multiplier.';
        $('nudgeRules').textContent =
          'Maw Wilds hold through cascades. Two or more on the settled grid start up to ' +
          rules.maxNudges +
          ' free nudges. The Maw Wilds drop a row and the other cells refill. A Portal Arrow lifts the Maw Wilds back to the top.';
        $('bonusRules').textContent =
          'Three Portals unlock Feeding Frenzy with ' +
          rules.bonusSpins +
          ' free spins. Each extra Portal adds one more. In Frenzy, 3 or more Portals add one spin per Portal. Each spin uses its highest Portal count across cascades and nudges. A Frenzy can award up to ' +
          rules.maxFreeSpins +
          ' free spins. The first free spin turns an entire reel into Mutation Wilds. Each winning bonus board raises the shared multiplier for the next board, up to ' +
          rules.maxBonusMultiplier +
          '×. The table shows base awards per credit bet. Up to ' +
          rules.maxCascades +
          ' cascades per spin. Round wins cap at ' +
          format(rules.winCap) +
          '× the bet.';
        $('optionRules').textContent =
          'Portal Boost costs ' +
          rules.portalBoostPercent +
          '% more and raises the Portal chance per new paid-round symbol from ' +
          rules.portalWeight / 10 +
          '% to ' +
          rules.boostedPortalWeight / 10 +
          '%. ' +
          'A bonus buy costs ' +
          rules.bonusBuyMultiple +
          '× the base bet and goes straight to Feeding Frenzy. Wins are calculated on the base bet.';
        const header = document.createElement('tr');
        for (const name of [
          'Squig',
          ...rules.matchCounts.map((value) => value + '+'),
        ]) {
          const th = document.createElement('th');
          th.scope = 'col';
          th.textContent = name;
          header.append(th);
        }
        $('payHead').append(header);
        for (const [id, row] of rules.pay.entries()) {
          const tr = document.createElement('tr');
          const label = document.createElement('th');
          label.scope = 'row';
          label.textContent = symbols[id][0];
          tr.append(label);
          for (const value of row) {
            const td = document.createElement('td');
            td.textContent = credits(value);
            tr.append(td);
          }
          $('pay').append(tr);
        }
        ladderNodes = rules.ladder.map((mult) => {
          const rung = document.createElement('span');
          rung.textContent = format(mult) + '×';
          return rung;
        });
        $('ladder').append(...ladderNodes);
        engine = rules;
        message('Ready to spin.');
        refreshBet();
      })
      .catch(() => {
        if (!disposed)
          message('The Maw could not load. Reload the cabinet to try again.');
      });

    return () => {
      disposed = true;
      lifetime.abort();
      window.clearTimeout(autoTimer);
      window.clearTimeout(timer);
      finishPause?.(false);
      audio?.close().catch(() => {});
      root.replaceChildren();
    };
  };
})();
