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

  window.UglyDexMawNudgeMount = function (host) {
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    const template = document.createElement('template');
    template.innerHTML =
      '<style>\n*{box-sizing:border-box}:host{display:block;margin:0;background:#140e1c;color:#f8e8ed;font:16px system-ui,sans-serif}.wrap{max-width:720px;margin:auto;padding:16px}.top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.top a{color:#f5b397;text-decoration:none}.tag{font-size:11px;letter-spacing:1px;color:#e1c5ec}.cab{margin-top:16px;border:2px solid #765174;border-radius:20px;background:linear-gradient(150deg,#38283c,#191220);box-shadow:0 12px 40px #0008;overflow:hidden}.hero{text-align:center;padding:16px;background:radial-gradient(ellipse,#5a2853,#211728);border-bottom:1px solid #805a69}.hero h1{margin:0;font-size:clamp(25px,6vw,42px);letter-spacing:-1px;color:#ffce80}.hero p{margin:4px 0;font-size:13px;color:#e9c5e7}.board{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;padding:10px;background:#100c16}.reel{display:grid;gap:4px}.cell{aspect-ratio:1;position:relative;min-width:0;display:grid;place-items:center;overflow:hidden;border:1px solid #614864;border-radius:7px;background:#40334a}.cell img{width:100%;height:100%;object-fit:contain;display:block}.cell.gold{border:2px solid #ffd477;background:#6f4a1d;box-shadow:inset 0 0 13px #eeb73e80}.cell.win{outline:2px solid #f5d9a0;outline-offset:-3px}.mult{position:absolute;bottom:2px;right:2px;padding:2px 5px;background:#21130a;color:#ffe797;border-radius:5px;font-weight:900;font-size:clamp(10px,2.8vw,19px)}.arrow{font-size:clamp(18px,8vw,48px);color:#d8abff;font-weight:900}.meters{display:grid;grid-template-columns:1fr 1fr;gap:1px;background:#57415b}.meter{padding:12px 16px;background:#241a2e}.meter small{display:block;color:#d1b4d2;font-size:11px;letter-spacing:1px}.meter strong{display:block;font-size:24px;color:#ffe1a6;font-variant-numeric:tabular-nums}.status{min-height:48px;padding:12px 16px;color:#e5cde8;background:#2d2037;font-size:14px}.controls{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px;flex-wrap:wrap}.controls button{font:inherit;color:#fff;background:#513656;border:1px solid #b189b5;border-radius:10px;padding:12px 20px;font-weight:800;cursor:pointer}.controls #spin{background:#d9ac59;color:#26160d;border-color:#fce3a8;flex:1;min-width:110px}.controls button:disabled{opacity:.45;cursor:default}.mode{display:flex;align-items:center;gap:8px;font-size:13px}.mode input{width:20px;height:20px;accent-color:#f2c06c}.rules{padding:14px 18px;border-top:1px solid #634766;color:#dfc8e2;font-size:13px;line-height:1.55}.rules summary{cursor:pointer;font-weight:800;color:#f5d5a0}.rules p{margin:9px 0}.pay{width:100%;border-collapse:collapse}.pay td,.pay th{padding:5px;text-align:right;border-bottom:1px solid #4e3a53}.pay td:first-child,.pay th:first-child{text-align:left}.note{font-size:12px;color:#c2afc7;line-height:1.5}@media(prefers-reduced-motion:no-preference){.cell{animation:land .22s ease-out}@keyframes land{from{opacity:.45;transform:translateY(-8px)}to{opacity:1;transform:none}}}\n</style><main class="wrap"><header class="top"><a href="/arcade/enter-the-maw">‹ Classic Enter The Maw</a><span class="tag">UGLY LABS · FREE PRACTICE · NO VALUE</span><a href="/arcade">Arcade lobby</a></header><section class="cab" aria-label="Enter The Maw Nudge practice game"><div class="hero"><h1>ENTER THE MAW</h1><p>MAW NUDGE · 40 PAYLINES · PRACTICE PREVIEW</p></div><div class="board" id="board" aria-label="Five reels, four rows"></div><div class="meters"><div class="meter"><small>ROUND SCORE</small><strong id="total">0</strong></div><div class="meter"><small>RESPINS</small><strong id="count">0</strong></div></div><div id="status" class="status" role="status" aria-live="polite">Press Spin to explore the new mechanic.</div><div class="controls"><label class="mode"><input id="overdrive" type="checkbox"> Maw Overdrive</label><button id="spin">SPIN</button><button id="next" disabled>Next respin</button></div><details class="rules"><summary>Rules &amp; practice paytable</summary><p>Match three or more Squigs from left to right on one of 40 original paylines. Mutation Wild substitutes for any regular Squig. Maw Wilds appear on reels 2–4; only the largest Maw Wild multiplier on a winning line applies.</p><p>Two Maw Wilds trigger the feature. Existing Maw Wilds move down one row while other cells refresh. A portal arrow on reel five gathers all Maw Wilds at the top of their respective reels. The feature ends when no Maw Wild remains, the 4,444-point cap is reached, or 60 respins have completed.</p><p>Standard wild multipliers: 1×, 2×, 3×, 5×, 10×, 15×, 25×. Overdrive: 50×, 100×, 500×, 1,000×. Both modes are free to explore. Probabilities and payout values are provisional original design choices, not verified against Star Nudge or calibrated for RTP.</p><table class="pay"><thead><tr><th>Symbol</th><th>3</th><th>4</th><th>5</th></tr></thead><tbody id="pay"></tbody></table><p>Displayed paytable values are divided by 40 per line, then multiplied by the highest matching wild multiplier and rounded to two decimals. Round score is capped at 4,444 practice points.</p></details></section><p class="note">No wallet, bets, balances, CHARM, prizes, cash-out, purchases or persistent scores. This is a standalone gameplay prototype; the existing game and ledger are unchanged.</p></main>';
    root.replaceChildren(template.content.cloneNode(true));

    const names = [
      'Ugly Cap',
      'Bandana',
      'Space Cowboy',
      '3D Specs',
      'Beige Half Cut',
      'Mutation Wild',
      'Maw Wild',
      'Portal Arrow',
    ];
    const files = ['210', '212', '2748', '328', '1497', 'wild', 'maw'];
    const $ = (id) => root.getElementById(id);
    let outcome = null,
      step = 0;
    function paint(frame) {
      const win = new Set(
        frame.wins.flatMap((w) => w.cells.map((c) => c.join(','))),
      );
      $('board').replaceChildren(
        ...frame.board.map((col, c) => {
          const reel = document.createElement('div');
          reel.className = 'reel';
          for (const [r, s] of col.entries()) {
            const cell = document.createElement('div');
            cell.className =
              'cell' +
              (s.id === 6 ? ' gold' : '') +
              (win.has(c + ',' + r) ? ' win' : '');
            if (s.id === 7) {
              cell.textContent = '↑';
              cell.classList.add('arrow');
              cell.setAttribute('aria-label', 'Portal Arrow');
            } else {
              const img = document.createElement('img');
              img.src = '/arcade/' + files[s.id] + '.webp';
              img.alt = names[s.id];
              cell.append(img);
            }
            if (s.id === 6) {
              const m = document.createElement('span');
              m.className = 'mult';
              m.textContent = s.mult + '×';
              cell.append(m);
            }
            reel.append(cell);
          }
          return reel;
        }),
      );
      $('total').textContent = frame.total.toLocaleString('en-US', {
        maximumFractionDigits: 2,
      });
      $('count').textContent = step;
    }
    function reveal() {
      const frame = outcome.frames[step];
      paint(frame);
      const more = step + 1 < outcome.frames.length;
      $('next').disabled = !more;
      $('spin').disabled = more;
      $('overdrive').disabled = more;
      const msg =
        step === 0
          ? outcome.feature
            ? 'MAW NUDGE triggered!'
            : 'Base spin complete.'
          : frame.arrow
            ? 'Portal reset — Maw Wilds return to the top.'
            : 'Maw Wilds nudge down.';
      $('status').textContent =
        msg +
        ' +' +
        frame.amount.toLocaleString('en-US') +
        ' practice points.' +
        (more
          ? ' Continue with Next respin.'
          : outcome.capped
            ? ' Round cap reached.'
            : outcome.limit
              ? ' Respin safety limit reached.'
              : ' Round complete.');
    }
    $('spin').onclick = () => {
      outcome = MawNudge.round($('overdrive').checked);
      step = 0;
      reveal();
    };
    $('next').onclick = () => {
      if (outcome && step + 1 < outcome.frames.length) {
        step++;
        reveal();
      }
    };
    for (const [id, row] of MawNudge.pay.entries()) {
      const tr = document.createElement('tr');
      for (const v of [names[id], ...row]) {
        const td = document.createElement('td');
        td.textContent = v;
        tr.append(td);
      }
      $('pay').append(tr);
    }
    paint({
      board: Array.from({ length: 5 }, (_, c) =>
        Array.from({ length: 4 }, (_, r) => ({ id: (c + r) % 5, mult: 1 })),
      ),
      wins: [],
      total: 0,
    });

    return () => root.replaceChildren();
  };
})();
