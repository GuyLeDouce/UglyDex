'use strict';

(function () {
  // Isolated no-value practice prototype. Not calibrated for any paid economy.
  const MawNudge = (function makeEngine() {
    const WILD = 5,
      GOLD = 6,
      ARROW = 7,
      CAP = 4444,
      MAX_RESPINS = 60;
    const pay = [
      [1, 3, 10],
      [1.5, 4, 12],
      [2, 5, 15],
      [3, 8, 25],
      [5, 15, 50],
    ];
    const lines = [];
    for (let r = 0; r < 4; r++) lines.push([r, r, r, r, r]);
    for (let r = 0; r < 4; r++)
      for (let s = 0; s < 4; s++)
        if (r !== s)
          lines.push([r, s, r, s, r], [r, r, s, r, r], [r, s, s, s, r]);
    const unique = [
      ...new Map(lines.map((l) => [l.join(','), l])).values(),
    ].slice(0, 40);
    function random(n) {
      const a = new Uint32Array(1),
        limit = 4294967296 - (4294967296 % n);
      do {
        crypto.getRandomValues(a);
      } while (a[0] >= limit);
      return a[0] % n;
    }
    const weights = [30, 25, 18, 12, 8, 7];
    function symbol(c, feature, ignite, draw) {
      const roll = draw(1000);
      if (c >= 1 && c <= 3 && roll < 20) {
        const t = draw(1000);
        const mult = ignite
          ? t < 900
            ? 50
            : t < 980
              ? 100
              : t < 998
                ? 500
                : 1000
          : t < 500
            ? 1
            : t < 750
              ? 2
              : t < 880
                ? 3
                : t < 950
                  ? 5
                  : t < 985
                    ? 10
                    : t < 997
                      ? 15
                      : 25;
        return { id: GOLD, mult };
      }
      if (feature && c === 4 && roll < 25) return { id: ARROW, mult: 1 };
      let x = draw(100);
      for (let i = 0; i < weights.length; i++) {
        if (x < weights[i]) return { id: i, mult: 1 };
        x -= weights[i];
      }
      throw Error('Invalid draw');
    }
    const goldCount = (b) => b.flat().filter((x) => x.id === GOLD).length;
    function score(board) {
      const wins = [];
      for (const [line, rows] of unique.entries()) {
        const cells = rows.map((r, c) => board[c][r]);
        let best = null;
        for (let id = 0; id < 5; id++) {
          let len = 0;
          while (len < 5 && [id, WILD, GOLD].includes(cells[len].id)) len++;
          if (len < 3) continue;
          const mult = Math.max(
            1,
            ...cells.slice(0, len).map((x) => (x.id === GOLD ? x.mult : 1)),
          );
          const amount =
            Math.round((pay[id][len - 3] * mult * 100) / unique.length) / 100;
          if (!best || amount > best.amount)
            best = {
              line,
              cells: rows.slice(0, len).map((r, c) => [c, r]),
              amount,
              mult,
            };
        }
        if (best) wins.push(best);
      }
      return wins;
    }
    function round(ignite = false, draw = random) {
      let board = Array.from({ length: 5 }, (_, c) =>
          Array.from({ length: 4 }, () => symbol(c, false, ignite, draw)),
        ),
        frames = [],
        total = 0,
        feature = goldCount(board) >= 2;
      function add(beforePortal = null) {
        const wins = score(board),
          raw = wins.reduce((s, x) => s + x.amount, 0),
          amount = Math.min(
            Math.round(raw * 100) / 100,
            Math.round((CAP - total) * 100) / 100,
          );
        total = Math.round((total + amount) * 100) / 100;
        frames.push({
          board: board.map((c) => c.map((x) => ({ ...x }))),
          wins,
          amount,
          total,
          beforePortal,
        });
      }
      add();
      for (let i = 0; feature && i < MAX_RESPINS && total < CAP; i++) {
        const old = board;
        board = Array.from({ length: 5 }, (_, c) =>
          Array.from({ length: 4 }, (_, r) =>
            r > 0 && old[c][r - 1].id === GOLD
              ? { ...old[c][r - 1] }
              : symbol(c, true, ignite, draw),
          ),
        );
        const arrow = board[4].some((x) => x.id === ARROW);
        const beforePortal = arrow ? board.slice() : null;
        if (arrow) {
          for (let c = 1; c <= 3; c++) {
            const locked = board[c].filter((x) => x.id === GOLD);
            const rest = board[c].filter((x) => x.id !== GOLD);
            board[c] = [...locked, ...rest];
          }
        }
        add(beforePortal);
        if (!goldCount(board)) break;
      }
      return {
        frames,
        total,
        feature,
        capped: total >= CAP,
        limit:
          frames.length === MAX_RESPINS + 1 &&
          goldCount(board) > 0 &&
          total < CAP,
      };
    }
    return {
      round,
      random,
      score,
      lines: unique,
      pay,
      CAP,
      MAX_RESPINS,
      WILD,
      GOLD,
      ARROW,
    };
  })();

  const symbols = [
    ['Ugly Cap #210', '210', '#b4c496'],
    ['Bandana #212', '212', '#c5b2d1'],
    ['Space Cowboy #2748', '2748', '#e5bd9c'],
    ['3D Specs #328', '328', '#a8c7bf'],
    ['Beige Half Cut #1497', '1497', '#e4c17d'],
    ['Mutation Wild', 'wild', '#553e5b'],
    ['Maw Wild', 'maw', '#54405f'],
    ['Portal Arrow', 'scatter', '#54405f'],
    ['Portal Scatter', 'scatter', '#54405f'],
  ];
  const opening = [
    [0, 2, 1, 3],
    [3, 1, 5, 2],
    [1, 4, 0, 2],
    [5, 0, 3, 1],
    [4, 3, 2, 0],
  ];
  const format = (value) =>
    value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const credits = (cents) => format(cents / 100);
  const stakeOptions = [5, 10, 25, 50, 100, 250];

  window.UglyDexMawNudgeMount = function (host, mode = 'nudge') {
    const cascade = mode === 'cascade';
    const reviewName = cascade ? 'winning group' : 'winning line';
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    const template = document.createElement('template');
    template.innerHTML = `
      <link rel="stylesheet" href="/arcade/maw/original.css">
      <link rel="stylesheet" href="/arcade/maw/nudge.css">
      <div class="maw-root nudge${cascade ? ' cascade-edition' : ''}">
        <nav class="mawtools" aria-label="Maw navigation">
          <a href="/arcade/enter-the-maw">‹ Classic Maw</a>
          <a href="/arcade/enter-the-maw?${cascade ? 'nudge' : 'cascade'}=1">${cascade ? 'Maw Nudge' : 'Maw Cascade'}</a>
          <a href="/arcade">Arcade lobby</a>
          <button type="button" id="sound" aria-label="Game sound" aria-pressed="false">♫</button>
        </nav>
        <div class="scene" aria-label="Ugly City skyline">
          <div class="sceneart"></div>
          <div class="scenecontent">
            <div class="eyebrow peach">UGLY ARCADE</div>
            <h2>ENTER THE <em>MAW</em></h2>
            <p>${cascade ? 'Cascade Edition' : 'Nudge Edition'}</p>
          </div>
        </div>
        <section class="cabinet" aria-label="The Maw Machine">
          <div class="marquee">
            <span class="lamps" aria-hidden="true"><i></i><i></i><i></i></span>
            <strong>${cascade ? 'MAW CASCADE' : 'THE MAW MACHINE'}</strong>
            <span class="lamps" aria-hidden="true"><i></i><i></i><i></i></span>
          </div>
          <div class="stats nudge-meters" aria-label="Practice credits">
            <div><span>Balance</span><strong id="balance">1,000</strong></div>
            <div><span>Bet</span><strong id="stake">25</strong></div>
            <div class="win-meter"><span>Round win</span><strong id="total">0</strong></div>
          </div>
          ${cascade ? '<div class="cascade-bonus" id="cascadeBonus" hidden><span>Portal free spins <b id="freeLeft">0</b></span><span>Multiplier <b id="cascadeMultiplier">1×</b></span></div>' : ''}
          <div class="playfield">
            <div class="reelbox" id="board" role="img" aria-label="Five reels, four rows"></div>
            <canvas id="payline" class="nudge-payline" aria-hidden="true" hidden></canvas>
            <div id="effect" class="nudge-effect" aria-hidden="true" hidden>
              <img id="effectArt" src="/arcade/maw.webp" alt="">
              <strong id="effectText"></strong>
            </div>
          </div>
          <div class="nudge-payout">
            <div class="nudge-result"><span>Last hit <b id="last">0</b></span><span>${cascade ? 'Cascades' : 'Respins'} <b id="count">0</b></span></div>
            <div class="nudge-line-review" hidden id="lineReview">
              <button type="button" id="previousLine" aria-label="Previous ${reviewName}">‹</button>
              <span id="lineDetail"></span>
              <button type="button" id="nextLine" aria-label="Next ${reviewName}">›</button>
            </div>
          </div>
          <div class="console">
            <div class="ticker" id="status" role="status">Ready to spin.</div>
            <div class="controlrow">
              <label class="nudge-stake" for="bet">Bet size <select id="bet"></select></label>
              <button type="button" id="spin">↻ <span id="spinText">SPIN</span></button>
              ${cascade ? '' : '<label class="nudge-mode"><input id="overdrive" type="checkbox"> Maw Overdrive</label>'}
            </div>
          </div>
        </section>
        <details class="guide nudge-rules">
          <summary>Rules &amp; paytable</summary>
          ${
            cascade
              ? '<p id="cascadeRules"></p><table><thead id="cascadePayHead"></thead><tbody id="pay"></tbody></table>'
              : `
          <p>Match three or more Squigs from left to right on any of 40 paylines. Mutation Wild substitutes for regular Squigs. Only the largest Maw Wild multiplier applies to each line.</p>
          <p>Two Maw Wilds start free, automatic respins. Maw Wilds on reels 2–4 move down a row each time. A Portal Arrow on reel five moves them to the top. Respins end when the Maw Wilds run out, at 60 respins or at the round cap of 4,444× the bet.</p>
          <p>Standard Maw Wilds range from 1× to 25×. Overdrive ranges from 50× to 1,000×. Each line pays the table value divided by 40, multiplied by the highest matching wild and rounded to two decimals before applying your bet size.</p>
          <table>
            <thead><tr><th scope="col">Squig</th><th scope="col">3</th><th scope="col">4</th><th scope="col">5</th></tr></thead>
            <tbody id="pay"></tbody>
          </table>`
          }
        </details>
        <footer><span>Practice credits reset when you leave this cabinet.</span></footer>
      </div>`;
    root.replaceChildren(template.content.cloneNode(true));

    const $ = (id) => root.getElementById(id);
    const cabinet = root.querySelector('.cabinet');
    const playfield = root.querySelector('.playfield');
    const payline = $('payline');
    const betPicker = $('bet');
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const intervals = new Set();
    let disposed = false;
    let timer;
    let finishPause;
    let audio;
    let busy = false;
    let balance = 100_000;
    let results = [];
    let currentLine = null;
    let lineIndex = -1;
    let displayedStep = -1;
    let cascadeEngine;

    for (const bet of stakeOptions) {
      const option = document.createElement('option');
      option.value = bet;
      option.textContent = bet + ' credits';
      option.selected = bet === 25;
      betPicker.append(option);
    }

    const message = (text) => {
      $('status').textContent = text;
    };
    const pause = (ms) =>
      new Promise((resolve) => {
        finishPause = resolve;
        timer = window.setTimeout(() => {
          finishPause = undefined;
          resolve(true);
        }, ms);
      });

    function tile({ id, mult }) {
      const [name, file, background] = symbols[id];
      const node = document.createElement('div');
      const image = new Image();
      node.className = 'tile';
      node.style.setProperty('--bg', background);
      image.src = '/arcade/' + file + '.webp';
      image.alt = name;
      node.append(image);
      if (id === 4) node.classList.add('legend');
      if (id >= MawNudge.WILD) node.classList.add('special');
      if (id === cascadeEngine?.portal) node.classList.add('portal-scatter');
      if (id === MawNudge.GOLD || id === MawNudge.ARROW) {
        const badge = document.createElement('span');
        badge.className = 'nudge-badge';
        badge.textContent = id === MawNudge.GOLD ? mult + '×' : '↑';
        node.classList.add(id === MawNudge.GOLD ? 'nudge-wild' : 'nudge-arrow');
        node.append(badge);
      }
      return node;
    }

    const reels = opening.map((column) => {
      const reel = document.createElement('div');
      reel.className = 'reel';
      reel.append(...column.map((id) => tile({ id: cascade ? id % 5 : id })));
      return reel;
    });
    $('board').append(...reels);

    $('sound').onclick = async () => {
      const button = $('sound');
      button.disabled = true;
      try {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) throw Error('Audio unavailable');
        audio ||= new Context();
        if (button.getAttribute('aria-pressed') === 'true') {
          await audio.suspend();
        } else {
          await audio.resume();
        }
        button.setAttribute('aria-pressed', String(audio.state === 'running'));
      } catch {
        button.setAttribute('aria-pressed', 'false');
      } finally {
        button.disabled = false;
      }
    };

    function tone(hz, seconds, wave, endPitch = hz, delay = 0) {
      if (audio?.state !== 'running') return;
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
      volume.gain.exponentialRampToValueAtTime(0.075, start + 0.009);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
      oscillator.connect(volume).connect(audio.destination);
      oscillator.start(start);
      oscillator.stop(start + seconds);
    }

    async function roll(board, reduced) {
      // Classic Maw rolls the portrait tiles and stops each reel left to right.
      const stops = reels.map((reel, column) => {
        reel.classList.add('rolling');
        if (reduced) return null;
        let frame = column;
        const id = window.setInterval(() => {
          frame++;
          reel.replaceChildren(
            ...opening[column].map((_, row) =>
              tile({ id: (frame * 3 + row + column) % (cascade ? 5 : 6) }),
            ),
          );
        }, 95);
        intervals.add(id);
        return id;
      });
      tone(185, 0.2, 'sine', 370);
      if (!(await pause(reduced ? 40 : 350))) return false;
      for (const [column, reel] of reels.entries()) {
        window.clearInterval(stops[column]);
        intervals.delete(stops[column]);
        reel.replaceChildren(...board[column].map(tile));
        reel.classList.remove('rolling');
        tone(415, 0.06, 'triangle', 290);
        if (!(await pause(reduced ? 10 : 115))) return false;
      }
      return true;
    }

    function displayBoard(board) {
      board.forEach((column, x) =>
        reels[x].replaceChildren(...column.map(tile)),
      );
    }

    function drawPayline() {
      if (cascade || !currentLine) return;
      const area = playfield.getBoundingClientRect();
      if (area.width === 0 || area.height === 0) return;
      const scale = window.devicePixelRatio || 1;
      payline.width = Math.round(area.width * scale);
      payline.height = Math.round(area.height * scale);
      const ctx = payline.getContext('2d');
      if (!ctx) return;
      ctx.scale(scale, scale);
      const points = currentLine.cells.map(([column, row]) => {
        const cell = reels[column].children[row].getBoundingClientRect();
        return [
          cell.left + cell.width / 2 - area.left,
          cell.top + cell.height / 2 - area.top,
        ];
      });
      ctx.beginPath();
      for (const [index, [x, y]] of points.entries()) {
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.strokeStyle = '#201020';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = '#fff1a3';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      for (const [x, y] of points) {
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#fff6c7';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#382136';
        ctx.stroke();
      }
    }

    const resize = new ResizeObserver(drawPayline);
    resize.observe(playfield);

    function showLine(index, matchingCells = []) {
      lineIndex = index;
      currentLine = results[index] ?? null;
      for (const reel of reels) {
        for (const cell of reel.children)
          cell.classList.remove('win', 'group-win');
      }
      payline.hidden = cascade || !currentLine;
      $('lineReview').hidden = !currentLine;
      if (!currentLine) return;
      const { cells, id, line, mult, payout, step, frame } = currentLine;
      if (step !== displayedStep) {
        displayBoard(frame.board);
        describeBoard(frame.board);
        displayedStep = step;
      }
      for (const [column, row] of matchingCells) {
        reels[column].children[row].classList.add('group-win');
      }
      for (const [column, row] of cells) {
        reels[column].children[row].classList.add('win');
      }
      const source = cascade
        ? cascadeCaption(frame) + ' · ' + cells.length + ' × ' + symbols[id][0]
        : (step ? 'Respin ' + step : 'Base spin') +
          ' · Line ' +
          (line + 1) +
          ' · ' +
          cells.length +
          ' matched';
      $('lineDetail').textContent =
        source +
        (mult > 1 ? ' · ' + mult + '×' : '') +
        ' · +' +
        credits(payout);
      $('previousLine').disabled = $('nextLine').disabled =
        busy || results.length < 2;
      drawPayline();
    }

    $('previousLine').onclick = () =>
      showLine((lineIndex + results.length - 1) % results.length);
    $('nextLine').onclick = () => showLine((lineIndex + 1) % results.length);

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
                    (id === MawNudge.GOLD ? ' ' + mult + '×' : ''),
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
      const start = results.length;
      for (const win of frame.wins) {
        const payout = Math.min(remaining, Math.round(win.amount * 100) * bet);
        remaining -= payout;
        if (payout) results.push({ ...win, payout, step, frame });
      }
      let best = -1;
      for (let index = start; index < results.length; index++) {
        if (best === -1 || results[index].payout > results[best].payout)
          best = index;
      }
      $('total').textContent = credits(Math.round(frame.total * 100) * bet);
      $('last').textContent = credits(Math.round(frame.amount * 100) * bet);
      $('count').textContent = cascade ? frame.chain : step;
      if (cascade && frame.freeSpin) {
        $('freeLeft').textContent = frame.freeRemaining;
        $('cascadeMultiplier').textContent = frame.mult + '×';
      }
      if (best >= 0) cabinet.classList.add('has-win');
      showLine(best, cascade ? frame.wins.flatMap(({ cells }) => cells) : []);
    }

    async function reveal(title, effect, reduced) {
      const layer = $('effect');
      $('effectText').textContent = title;
      $('effectArt').src =
        effect === 'portal' ? '/arcade/scatter.webp' : '/arcade/maw.webp';
      layer.dataset.scene = effect;
      layer.hidden = false;
      tone(98, 0.3, 'triangle', 62);
      tone(effect === 'portal' ? 698 : 523, 0.24, 'sine', 784, 0.08);
      const active = await pause(reduced ? 180 : 530);
      layer.hidden = true;
      return active;
    }

    function cascadeCaption(frame) {
      const spin = frame.freeSpin ? 'Free spin ' + frame.freeSpin : 'Base spin';
      return frame.chain ? spin + ' · Cascade ' + frame.chain : spin;
    }

    async function tumble(frame, reduced) {
      showLine(-1);
      message('Winning Squigs clear · New symbols drop in');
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

    async function playCascades(round, bet, reduced) {
      for (const [step, frame] of round.frames.entries()) {
        const next = round.frames[step + 1];
        if (frame.chain) {
          if (!(await tumble(frame, reduced))) return false;
        } else {
          showLine(-1);
          if (frame.freeSpin === 1) {
            cabinet.classList.add('nudge-active');
            root.querySelector('.scene').classList.add('portal-night');
            $('cascadeBonus').hidden = false;
            $('freeLeft').textContent = cascadeEngine.bonusSpins;
            message(
              'Three Portals opened · ' +
                cascadeEngine.bonusSpins +
                ' free spins',
            );
            if (!(await reveal('PORTAL FREE SPINS', 'portal', reduced)))
              return false;
          }
          message(
            frame.freeSpin
              ? 'Free spin ' + frame.freeSpin + ' · ' + frame.mult + '×'
              : 'Reels in motion…',
          );
          if (!(await roll(frame.board, reduced))) return false;
        }
        paint(frame, step, bet);
        message(
          cascadeCaption(frame) +
            ' · ' +
            (frame.amount
              ? '+' + credits(Math.round(frame.amount * 100) * bet) + ' credits'
              : 'No match'),
        );
        if (frame.freeSpin && frame.nextMultiplier > frame.mult) {
          if (!(await pause(reduced ? 90 : 350))) return false;
          $('cascadeMultiplier').textContent = frame.nextMultiplier + '×';
          message('Portal multiplier grew to ' + frame.nextMultiplier + '×');
          tone(392, 0.18, 'triangle', 587);
        }
        if (next && !(await pause(reduced ? 90 : frame.amount ? 430 : 230)))
          return false;
      }
      return true;
    }

    async function nudge(previous, frame, reduced) {
      showLine(-1);
      message('Symbols clear · Maw Wilds drop one row');
      if (!reduced) {
        previous.board.forEach((column, x) => {
          column.forEach(({ id }, y) => {
            reels[x].children[y].classList.add(
              id === MawNudge.GOLD && y < column.length - 1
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
            if (previous.board[x][y - 1]?.id !== MawNudge.GOLD)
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
            if (id !== MawNudge.GOLD) return;
            const cell = reels[x].children[y];
            cell.style.setProperty('--portal-shift', String(wildRow++ - y));
            cell.classList.add('portal-lift');
          });
        });
      }
      if (!(await reveal('PORTAL RESET', 'portal', reduced))) return false;
      displayBoard(frame.board);
      return true;
    }

    async function playNudge(round, bet, reduced) {
      if (!(await roll(round.frames[0].board, reduced))) return false;
      paint(round.frames[0], 0, bet);
      if (round.feature) {
        cabinet.classList.add('nudge-active');
        message('Maw Nudge triggered · Automatic respins');
        if (currentLine && !(await pause(reduced ? 140 : 680))) return false;
        if (!(await reveal('MAW NUDGE', 'trigger', reduced))) return false;
      }
      for (let step = 1; step < round.frames.length; step++) {
        const frame = round.frames[step];
        if (!(await nudge(round.frames[step - 1], frame, reduced)))
          return false;
        paint(frame, step, bet);
        message(
          (frame.beforePortal ? 'Portal reset' : 'Respin ' + step) +
            ' · +' +
            credits(Math.round(frame.amount * 100) * bet) +
            ' credits',
        );
        if (
          step < round.frames.length - 1 &&
          !(await pause(reduced ? 140 : currentLine ? 820 : 400))
        )
          return false;
      }
      return true;
    }

    function refreshBet() {
      const short = balance < Number(betPicker.value) * 100;
      $('spin').disabled = busy || short || (cascade && !cascadeEngine);
      betPicker.disabled = busy;
      if (!cascade) $('overdrive').disabled = busy;
      for (const option of betPicker.options) {
        option.disabled = balance < Number(option.value) * 100;
      }
      if (balance < stakeOptions[0] * 100)
        message(
          'Out of practice credits. Reopen the cabinet to start a new session.',
        );
      else if (short) message('Choose a smaller practice bet to keep playing.');
    }
    betPicker.onchange = refreshBet;
    refreshBet();

    $('spin').onclick = async () => {
      const bet = Number(betPicker.value);
      if (
        busy ||
        disposed ||
        (cascade && !cascadeEngine) ||
        !stakeOptions.includes(bet) ||
        balance < bet * 100
      )
        return;
      busy = true;
      const reduced = reducedMotion.matches;
      const before = balance;
      balance -= bet * 100;
      $('balance').textContent = credits(balance);
      $('stake').textContent = format(bet);
      results = [];
      showLine(-1);
      cabinet.classList.remove('has-win');
      refreshBet();
      $('board').setAttribute('aria-busy', 'true');
      $('spinText').textContent = 'SPINNING';
      message('Reels in motion…');
      $('total').textContent = '0';
      $('last').textContent = '—';
      $('count').textContent = '0';
      if (cascade) {
        root.querySelector('.scene').classList.remove('portal-night');
        $('cascadeBonus').hidden = true;
        $('cascadeMultiplier').textContent = '1×';
      }
      try {
        const round = cascade
          ? cascadeEngine.cascadeRound(MawNudge.random)
          : MawNudge.round($('overdrive').checked);
        const play = cascade ? playCascades : playNudge;
        if (!(await play(round, bet, reduced))) return;
        const payout = Math.round(round.total * 100) * bet;
        balance += payout;
        $('balance').textContent = credits(balance);
        const ending = round.capped
          ? 'Round cap reached'
          : round.limit
            ? 'Respin limit reached'
            : round.feature
              ? cascade
                ? 'Portal free spins complete'
                : 'Maw Nudge complete'
              : cascade
                ? 'Maw Cascade complete'
                : 'Spin complete';
        message(ending + ' · Bet ' + format(bet) + ' · Won ' + credits(payout));
        if (payout > 0) {
          tone(523, 0.2, 'triangle');
          tone(784, 0.22, 'triangle', 784, 0.09);
        }
      } catch {
        balance = before;
        $('balance').textContent = credits(balance);
        $('total').textContent =
          $('last').textContent =
          $('count').textContent =
            '0';
        results = [];
        showLine(-1);
        message('The spin could not finish. Your practice bet was returned.');
      } finally {
        for (const id of intervals) window.clearInterval(id);
        intervals.clear();
        busy = false;
        if (!disposed) {
          reels.forEach((reel) => reel.classList.remove('rolling'));
          cabinet.classList.remove('nudge-active');
          $('board').removeAttribute('aria-busy');
          refreshBet();
          $('spinText').textContent = 'SPIN';
          if (lineIndex === -1 && results.length) {
            $('lineReview').hidden = false;
            $('lineDetail').textContent =
              'Review ' +
              results.length +
              ' ' +
              reviewName +
              (results.length === 1 ? '' : 's');
            $('previousLine').disabled = true;
            $('nextLine').disabled = false;
          } else if (lineIndex !== -1) {
            $('previousLine').disabled = $('nextLine').disabled =
              results.length < 2;
          }
        }
      }
    };

    function addPayRows(pay, formatValue = String) {
      for (const [id, row] of pay.entries()) {
        const tr = document.createElement('tr');
        const label = document.createElement('th');
        label.scope = 'row';
        label.textContent = symbols[id][0];
        tr.append(label);
        for (const value of row) {
          const td = document.createElement('td');
          td.textContent = formatValue(value);
          tr.append(td);
        }
        $('pay').append(tr);
      }
    }
    if (cascade) {
      message('Loading Maw Cascade…');
      import('./cascade-engine.js')
        .then((engine) => {
          if (disposed) return;
          cascadeEngine = engine;
          $('cascadeRules').textContent =
            engine.matchCounts[0] +
            ' or more matching Squigs pay anywhere. Winning tiles clear and the rest fall into place, with up to ' +
            engine.maxCascades +
            ' cascades per spin. Three Portals on the settled base board start ' +
            engine.bonusSpins +
            ' free spins. All groups on a free-spin board use the current multiplier. Each board that pays raises the multiplier by 1× for the next board, up to ' +
            engine.maxMultiplier +
            '×. Table values are per credit bet. Round wins cap at ' +
            format(engine.winCap) +
            '× the bet.';
          const header = document.createElement('tr');
          for (const name of [
            'Squig',
            ...engine.matchCounts.map((value) => value + '+'),
          ]) {
            const th = document.createElement('th');
            th.scope = 'col';
            th.textContent = name;
            header.append(th);
          }
          $('cascadePayHead').append(header);
          addPayRows(engine.pay, credits);
          message('Ready to spin.');
          refreshBet();
        })
        .catch(() => {
          if (!disposed)
            message(
              'Maw Cascade could not load. Reload the cabinet to try again.',
            );
        });
    } else addPayRows(MawNudge.pay);

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      for (const id of intervals) window.clearInterval(id);
      intervals.clear();
      finishPause?.(false);
      resize.disconnect();
      audio?.close().catch(() => {});
      root.replaceChildren();
    };
  };
})();
