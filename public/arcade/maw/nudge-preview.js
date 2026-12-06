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
      function add(arrow = false) {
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
          arrow,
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
        if (arrow) {
          for (let c = 1; c <= 3; c++) {
            const locked = board[c].filter((x) => x.id === GOLD);
            const rest = board[c].filter((x) => x.id !== GOLD);
            board[c] = [...locked, ...rest];
          }
        }
        add(arrow);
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

  window.UglyDexMawNudgeMount = function (host) {
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    const template = document.createElement('template');
    template.innerHTML = `
      <link rel="stylesheet" href="/arcade/maw/original.css">
      <link rel="stylesheet" href="/arcade/maw/nudge.css">
      <div class="maw-root nudge">
        <nav class="mawtools" aria-label="Maw navigation">
          <a href="/arcade/enter-the-maw">‹ Classic Maw</a>
          <a href="/arcade">Arcade lobby</a>
          <button type="button" id="sound" aria-label="Game sound" aria-pressed="false">♫</button>
        </nav>
        <div class="scene" aria-label="Ugly City skyline">
          <div class="sceneart"></div>
          <div class="scenecontent">
            <div class="eyebrow peach">UGLY ARCADE</div>
            <h2>ENTER THE <em>MAW</em></h2>
            <p>Nudge Edition</p>
          </div>
        </div>
        <section class="cabinet" aria-label="The Maw Machine">
          <div class="marquee">
            <span class="lamps" aria-hidden="true"><i></i><i></i><i></i></span>
            <strong>THE MAW MACHINE</strong>
            <span class="lamps" aria-hidden="true"><i></i><i></i><i></i></span>
          </div>
          <div class="playfield">
            <div class="reelbox" id="board" role="img" aria-label="Five reels, four rows"></div>
            <div id="effect" class="nudge-effect" aria-hidden="true" hidden>
              <img src="/arcade/maw.webp" alt="">
              <strong id="effectText"></strong>
            </div>
          </div>
          <div class="ticker" id="status" role="status">Ready to spin.</div>
          <div class="console">
            <div class="stats">
              <div><span>Round score</span><strong id="total">0</strong></div>
              <div><span>Last spin</span><strong id="last">0</strong></div>
              <div><span>Respins</span><strong id="count">0</strong></div>
            </div>
            <div class="controlrow">
              <button type="button" id="spin">↻ <span id="spinText">SPIN</span></button>
              <label class="nudge-mode"><input id="overdrive" type="checkbox"> Maw Overdrive</label>
            </div>
          </div>
        </section>
        <details class="guide nudge-rules">
          <summary>Rules &amp; paytable</summary>
          <p>Match three or more Squigs from left to right on any of 40 paylines. Mutation Wild substitutes for regular Squigs. Only the largest Maw Wild multiplier applies to each line.</p>
          <p>Two Maw Wilds start automatic respins. Maw Wilds on reels 2–4 move down a row each time. A Portal Arrow on reel five moves them to the top. Respins end when the Maw Wilds run out, at 60 respins or at the 4,444-point round cap.</p>
          <p>Standard Maw Wilds range from 1× to 25×. Overdrive ranges from 50× to 1,000×. Points per line use the table value divided by 40, multiplied by the highest matching wild multiplier, then rounded to two decimals.</p>
          <table>
            <thead><tr><th scope="col">Squig</th><th scope="col">3</th><th scope="col">4</th><th scope="col">5</th></tr></thead>
            <tbody id="pay"></tbody>
          </table>
        </details>
        <footer><span>Free practice · No-value points</span></footer>
      </div>`;
    root.replaceChildren(template.content.cloneNode(true));

    const $ = (id) => root.getElementById(id);
    const cabinet = root.querySelector('.cabinet');
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const intervals = new Set();
    let disposed = false;
    let timer;
    let finishPause;
    let audio;
    let busy = false;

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
      reel.append(...column.map((id) => tile({ id })));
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
              tile({ id: (frame * 3 + row + column) % 6 }),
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

    function paint(frame, step) {
      for (const reel of reels) {
        for (const cell of reel.children) cell.classList.remove('win');
      }
      for (const win of frame.wins) {
        for (const [column, row] of win.cells) {
          reels[column].children[row].classList.add('win');
        }
      }
      $('board').setAttribute(
        'aria-label',
        frame.board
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
      $('total').textContent = format(frame.total);
      $('last').textContent = format(frame.amount);
      $('count').textContent = step;
    }

    async function reveal(title, effect, reduced) {
      const layer = $('effect');
      $('effectText').textContent = title;
      layer.dataset.scene = effect;
      layer.hidden = false;
      tone(98, 0.3, 'triangle', 62);
      tone(effect === 'portal' ? 698 : 523, 0.24, 'sine', 784, 0.08);
      const active = await pause(reduced ? 180 : 530);
      layer.hidden = true;
      return active;
    }

    async function nudge(previous, frame, reduced) {
      message(
        frame.arrow
          ? 'Portal Arrow · Maw Wilds return to the top'
          : 'Maw Wilds nudge down one row…',
      );
      if (!reduced) {
        previous.board.forEach((column, x) => {
          column.forEach(({ id }, y) => {
            if (id === MawNudge.GOLD)
              reels[x].children[y].classList.add('nudging');
          });
        });
      }
      tone(262, 0.2, 'triangle', 175);
      if (!(await pause(reduced ? 45 : 265))) return false;
      frame.board.forEach((column, x) =>
        reels[x].replaceChildren(...column.map(tile)),
      );
      return !frame.arrow || (await reveal('PORTAL RESET', 'portal', reduced));
    }

    $('spin').onclick = async () => {
      if (busy || disposed) return;
      busy = true;
      const overdrive = $('overdrive');
      const reduced = reducedMotion.matches;
      $('spin').disabled = overdrive.disabled = true;
      $('board').setAttribute('aria-busy', 'true');
      $('spinText').textContent = 'SPINNING';
      message('Reels in motion…');
      $('total').textContent = '0';
      $('last').textContent = '—';
      $('count').textContent = '0';
      try {
        const round = MawNudge.round(overdrive.checked);
        if (!(await roll(round.frames[0].board, reduced))) return;
        paint(round.frames[0], 0);
        if (round.feature) {
          cabinet.classList.add('nudge-active');
          message('Maw Nudge triggered · Automatic respins');
          if (!(await reveal('MAW NUDGE', 'trigger', reduced))) return;
        }
        for (let step = 1; step < round.frames.length; step++) {
          const frame = round.frames[step];
          if (!(await nudge(round.frames[step - 1], frame, reduced))) return;
          paint(frame, step);
          message(
            (frame.arrow ? 'Portal reset' : 'Respin ' + step) +
              ' · +' +
              format(frame.amount) +
              ' practice points',
          );
          if (
            step < round.frames.length - 1 &&
            !(await pause(reduced ? 90 : 270))
          )
            return;
        }
        const ending = round.capped
          ? 'Round cap reached'
          : round.limit
            ? 'Respin limit reached'
            : round.feature
              ? 'Maw Nudge complete'
              : 'Spin complete';
        message(ending + ' · ' + format(round.total) + ' practice points');
        if (round.total > 0) {
          tone(523, 0.2, 'triangle');
          tone(784, 0.22, 'triangle', 784, 0.09);
        }
      } catch {
        message('The spin could not finish. Press Spin to try again.');
      } finally {
        for (const id of intervals) window.clearInterval(id);
        intervals.clear();
        if (!disposed) {
          reels.forEach((reel) => reel.classList.remove('rolling'));
          cabinet.classList.remove('nudge-active');
          $('board').removeAttribute('aria-busy');
          $('spin').disabled = overdrive.disabled = false;
          $('spinText').textContent = 'SPIN';
        }
        busy = false;
      }
    };

    for (const [id, row] of MawNudge.pay.entries()) {
      const tr = document.createElement('tr');
      const label = document.createElement('th');
      label.scope = 'row';
      label.textContent = symbols[id][0];
      tr.append(label);
      for (const value of row) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.append(td);
      }
      $('pay').append(tr);
    }

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      for (const id of intervals) window.clearInterval(id);
      intervals.clear();
      finishPause?.(false);
      audio?.close().catch(() => {});
      root.replaceChildren();
    };
  };
})();
