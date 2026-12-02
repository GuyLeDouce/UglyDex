// End-to-end HTTP test of UglyDex PR128 against the REAL Arcade server (PR #4).
// Not part of `vitest`: it needs both services running. See docs/arcade/runbook.md
// ("Cross-service e2e") for the exact commands. Fake secrets, disposable DB only.
//   UD=http://localhost:8080 ARCADE=http://127.0.0.1:9099 ARCADE_DIR=/tmp/arcade-pr4 \
//   ORIGIN=https://<public host> node tests/e2e/arcade-real.mjs [--timeout]
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const UD = process.env.UD ?? 'http://localhost:8080';
const ARCADE = process.env.ARCADE ?? 'http://127.0.0.1:9099';
const DIR = process.env.ARCADE_DIR ?? '/tmp/arcade-pr4';
const ORIGIN = process.env.ORIGIN ?? UD;
const SECRET = 's'.repeat(40);
const require = createRequire(import.meta.url);
const { signToken, OPERATIONS } = require(
  `${DIR}/server/arcade/uglydex-bridge.js`,
);
const { QUESTIONS } = require(`${DIR}/server/interview-questions.js`);
const answers = new Map(QUESTIONS.map((q) => [q.id, q.correctOptionId]));

let pass = 0,
  fail = 0;
const ok = (c, name, extra) => {
  if (c) pass++;
  else {
    fail++;
    console.log('FAIL', name, extra ?? '');
  }
};
const ADMIN = {
  sub: '11111111-1111-1111-1111-111111111111',
  dsc: '333333333333333333',
};
const MEMBER = {
  sub: '22222222-2222-2222-2222-222222222222',
  dsc: '444444444444444444',
};

async function ud(
  path,
  {
    token,
    method = 'GET',
    body,
    origin = ORIGIN,
    ctype = 'application/json',
    headers = {},
  } = {},
) {
  const h = { ...headers };
  if (token) h.Cookie = `uglydex_session=${token}`;
  if (method !== 'GET') {
    if (origin) h.Origin = origin;
    if (ctype) h['Content-Type'] = ctype;
  }
  let r;
  for (let i = 0; i < 3; i++) {
    // the guard allows 120 requests per minute per account: wait out the bucket
    r = await fetch(UD + path, {
      method,
      headers: h,
      body:
        body === undefined
          ? undefined
          : typeof body === 'string'
            ? body
            : JSON.stringify(body),
    });
    if (r.status !== 429) break;
    await new Promise((x) => setTimeout(x, 60000 - (Date.now() % 60000) + 500));
  }
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: r.status, json, text, headers: r.headers };
}
async function direct(
  op,
  body,
  id = ADMIN,
  over = {},
  { raw: rawOverride, noAuth } = {},
) {
  const o = OPERATIONS[op];
  const signed = body === undefined ? '' : JSON.stringify(body);
  const raw = rawOverride ?? signed;
  const now = Math.floor(Date.now() / 1000);
  const c = {
    v: 1,
    iss: 'uglydex',
    aud: 'ugly-arcade',
    kid: 'k1',
    sub: id.sub,
    dsc: id.dsc,
    adm: true,
    iat: now,
    exp: now + 30,
    jti: crypto.randomBytes(16).toString('hex'),
    op,
    m: o.method,
    p: o.path,
    bh: crypto.createHash('sha256').update(signed).digest('hex'),
    ...over,
  };
  const headers = noAuth
    ? {}
    : { Authorization: 'UglyDex-Bridge ' + signToken(c, SECRET) };
  if (raw) headers['Content-Type'] = 'application/json';
  const r = await fetch(ARCADE + o.path, {
    method: o.method,
    headers,
    body: raw || undefined,
  });
  const json = await r.json().catch(() => null);
  return { status: r.status, json, token: headers.Authorization };
}
const P = '/api/arcade/insquigniation/practice';
const start = () =>
  ud(`${P}/start`, { token: 'admintoken', method: 'POST', body: {} });
const choice = (run, q, sel) =>
  ud(`${P}/choice`, {
    token: 'admintoken',
    method: 'POST',
    body: { runId: run, questionId: q, selectedOptionId: sel },
  });
const advance = (run, action) =>
  ud(`${P}/advance`, {
    token: 'admintoken',
    method: 'POST',
    body: { runId: run, action },
  });
const active = () => ud(`${P}/active`, { token: 'admintoken' });
const wrongOf = (q) => q.options.find((o) => o.id !== answers.get(q.id)).id;
const FORBIDDEN = [
  'payout',
  'wallet',
  'clientId',
  'mode',
  'redeemable',
  'scoreUnit',
  'charmStack',
  'charmFinal',
  'correctOptionId_pre',
];

async function reset() {
  // clear any active run through the real UI path
  const a = await active();
  if (a.json?.run) await advance(a.json.run.runId, 'abandon');
}
const noSecrets = (r, name) =>
  ok(
    !/UglyDex-Bridge|"v1\.[A-Za-z0-9_-]{20}|sssssssss/.test(r.text),
    `no token/secret in ${name}`,
  );

// ---- A. access matrix (every route + page) --------------------------------
const routes = [
  ['GET', '/api/arcade/status'],
  ['GET', `${P}/active`],
  ['POST', `${P}/start`, {}],
  ['POST', '/api/arcade/maw/practice/spin', { bet: 25 }],
  ['GET', '/arcade'],
  ['GET', '/arcade/insquigniation'],
  ['GET', '/arcade/enter-the-maw'],
  ['GET', '/arcade/wallet'],
  ['GET', '/admin/arcade'],
];
const denied = {
  guest: undefined,
  member: 'membertoken',
  'wallet-session': 'walletsess',
  'null-provenance': 'legacynull',
  expired: 'expiredsess',
  garbage: 'x'.repeat(40),
};
for (const [who, token] of Object.entries(denied))
  for (const [m, p, b] of routes) {
    const r = await ud(p, { token, method: m, body: b });
    ok(r.status === 404, `${who} ${m} ${p} -> 404`, r.status);
    ok(
      !/practice interview|Runs played|charm/i.test(
        r.text.replace(/<head>.*<\/head>/s, ''),
      ) || r.status === 404,
      `${who} no data ${p}`,
    );
  }
for (const h of [
  { 'x-forwarded-user': '333333333333333333' },
  { 'x-admin': '1' },
  { 'x-discord-id': '333333333333333333' },
  { 'x-arcade-admin': 'true' },
  { authorization: 'Bearer admintoken' },
]) {
  const r = await ud('/api/arcade/status', { headers: h });
  ok(r.status === 404, `spoofed header ${Object.keys(h)[0]} -> 404`, r.status);
}
await reset();
for (const [m, p, b] of routes) {
  const r = await ud(p, { token: 'admintoken', method: m, body: b });
  ok(r.status === 200, `admin ${m} ${p} -> 200`, r.status);
  ok(
    /no-store/.test(r.headers.get('cache-control') ?? ''),
    `no-store ${p}`,
    r.headers.get('cache-control'),
  );
  noSecrets(r, `admin ${p}`);
}

// ---- B. CSRF / bounds -------------------------------------------------------
await reset();
for (const [name, opt, want] of [
  ['bad Origin', { origin: 'https://evil.example' }, 404],
  ['missing Origin', { origin: null }, 404],
  ['text/plain', { ctype: 'text/plain' }, 415],
  ['no content-type', { ctype: null }, 415],
  [
    'cross-site fetch metadata',
    { headers: { 'Sec-Fetch-Site': 'cross-site' } },
    404,
  ],
]) {
  const r = await ud(`${P}/start`, {
    token: 'admintoken',
    method: 'POST',
    body: {},
    ...opt,
  });
  ok(r.status === want, `CSRF ${name} -> ${want}`, r.status);
}
ok((await active()).json.run === null, 'rejected CSRF starts created no run');
for (const [name, body] of [
  ['non-empty start', { x: 1 }],
  ['array', []],
  ['huge', 'a'.repeat(5000)],
  ['bad json', '{'],
]) {
  const r = await ud(`${P}/start`, {
    token: 'admintoken',
    method: 'POST',
    body,
  });
  ok(r.status === 400, `start body ${name} -> 400`, r.status);
}
for (const [name, body] of [
  ['missing key', { runId: ADMIN.sub }],
  [
    'extra key',
    {
      runId: ADMIN.sub,
      questionId: 'a',
      selectedOptionId: 'a',
      clientId: 'x',
      mode: 'reward',
    },
  ],
  ['bad uuid', { runId: 'nope', questionId: 'a', selectedOptionId: 'a' }],
  ['number option', { runId: ADMIN.sub, questionId: 'a', selectedOptionId: 3 }],
]) {
  const r = await ud(`${P}/choice`, {
    token: 'admintoken',
    method: 'POST',
    body,
  });
  ok(r.status === 400, `choice ${name} -> 400`, r.status);
}
for (const body of [
  { runId: ADMIN.sub, action: 'win' },
  { runId: ADMIN.sub, action: 'cashout', payout: 99 },
]) {
  const r = await ud(`${P}/advance`, {
    token: 'admintoken',
    method: 'POST',
    body,
  });
  ok(
    r.status === 400,
    `advance ${JSON.stringify(body.action)} invalid -> 400`,
    r.status,
  );
}

// ---- C. practice: partial (wrong answer ends run) + DTO ---------------------
let s = await start();
ok(
  s.status === 200 && s.json.run?.question,
  'start 200 with question',
  JSON.stringify(s.json),
);
const q1 = s.json.run.question,
  run1 = s.json.run.runId;
for (const k of FORBIDDEN.slice(0, 5))
  ok(!(k in s.json) && !(k in s.json.run), `DTO drops ${k}`);
ok(
  !JSON.stringify(s.json).includes('correctOptionId') &&
    !('correctAnswerText' in s.json),
  'no answer in unanswered question',
);
ok(
  typeof q1.prompt === 'string' &&
    q1.options.every((o) => typeof o.text === 'string'),
  'prompt/options localized -> strings',
);
ok(
  s.json.practice === true && s.json.nonRedeemable === true,
  'labelled non-redeemable',
);
const again = await start();
ok(again.status === 409, 'second start while active -> 409', again.status);
ok(!JSON.stringify(again.json).includes('payout'), 'no payout in 409');
const act = await active();
ok(
  act.json.run?.runId === run1 && !('correctOptionId' in act.json.run.question),
  'active resumes same run, no answer',
);
const wrongQ = await choice(run1, 'wrong-question-id', wrongOf(q1));
ok(
  wrongQ.status === 409 || wrongQ.status === 400 || wrongQ.status === 404,
  'wrong question id refused',
  wrongQ.status,
);
const badOpt = await choice(run1, q1.id, 'zz');
ok(
  badOpt.status >= 400 && badOpt.status < 500,
  'invalid option refused',
  badOpt.status,
);
const nullEarly = await choice(run1, q1.id, null);
ok(
  nullEarly.status >= 400 && nullEarly.status < 500,
  'null (timeout) answer before expiry refused',
  nullEarly.status,
);
const wr = await choice(run1, q1.id, wrongOf(q1));
ok(
  wr.status === 200 &&
    wr.json.feedback?.wasCorrect === false &&
    wr.json.final === true,
  'wrong answer -> feedback + final',
  JSON.stringify(wr.json),
);
ok(
  wr.json.feedback?.correctOptionId === answers.get(q1.id),
  'feedback reveals answer only after evaluation',
);
ok(
  !JSON.stringify(wr.json).includes('payout') &&
    !/\$?CHARM/i.test(wr.json.endCopy ?? ''),
  'no payout / CHARM copy on end',
);
const dup = await choice(run1, q1.id, answers.get(q1.id));
ok(
  dup.status >= 400 && dup.status < 500,
  'answer after final refused',
  dup.status,
);
ok((await active()).json.run === null, 'no active run after final');

// ---- D. full clear (15 correct) --------------------------------------------
s = await start();
let run = s.json.run,
  last,
  steps = 0,
  cashoutSeen = [];
while (run?.question && steps++ < 20) {
  const r = await choice(
    run.runId,
    run.question.id,
    answers.get(run.question.id),
  );
  ok(
    r.status === 200 && r.json.feedback?.wasCorrect === true,
    `correct answer #${steps}`,
    JSON.stringify(r.json),
  );
  last = r.json;
  if (r.json.final) break;
  if (r.json.cashoutAvailable) cashoutSeen.push(steps);
  const premature = await advance(run.runId, 'continue');
  ok(premature.status === 200, `continue #${steps}`, premature.status);
  run = premature.json.run;
}
ok(
  steps === 15 && last.final === true,
  'full clear after 15 correct',
  `steps=${steps}`,
);
ok(
  JSON.stringify(cashoutSeen) === JSON.stringify([5, 8, 10, 12, 13, 14]),
  'cashout offered exactly at checkpoints',
  JSON.stringify(cashoutSeen),
);
ok(
  last.run.finalScore > last.run.score,
  'clear bonus added to practice score',
  JSON.stringify(last.run),
);
ok(!JSON.stringify(last).includes('payout'), 'no payout on clear');

// ---- E. cashout path, continue-while-open, abandon -------------------------
s = await start();
run = s.json.run;
const early = await advance(run.runId, 'continue');
ok(early.status === 409, 'continue while question open -> 409', early.status);
const earlyCash = await advance(run.runId, 'cashout');
ok(
  earlyCash.status === 409,
  'cashout while question open -> 409',
  earlyCash.status,
);
let n = 0;
while (n < 5) {
  n++;
  const r = await choice(
    run.runId,
    run.question.id,
    answers.get(run.question.id),
  );
  if (n < 5) {
    ok(r.json.cashoutAvailable !== true, `no cashout at ${n}`);
    run = (await advance(run.runId, 'continue')).json.run;
  } else {
    ok(
      r.json.cashoutAvailable === true,
      'cashout available at checkpoint 5',
      JSON.stringify(r.json),
    );
    const c = await advance(run.runId, 'cashout');
    ok(
      c.status === 200 &&
        c.json.final === true &&
        c.json.run.status !== 'active',
      'cashout ends run',
      JSON.stringify(c.json),
    );
    ok(
      !JSON.stringify(c.json).includes('payout') &&
        !/\$?CHARM/i.test(c.json.endCopy ?? ''),
      'cashout no payout/CHARM copy',
    );
    const c2 = await advance(run.runId, 'cashout');
    ok(
      c2.status >= 400 && c2.status < 500,
      'second cashout refused',
      c2.status,
    );
  }
}
s = await start();
run = s.json.run;
const ab = await advance(run.runId, 'abandon');
ok(ab.status === 200, 'abandon -> 200', ab.status);
ok((await active()).json.run === null, 'abandon clears run');
const abDup = await advance(run.runId, 'abandon');
ok(abDup.status === 404, 'abandon again -> 404', abDup.status);

// ---- F. cross-account ownership (direct signed, real backend) --------------
const m = await direct('insquigniationPracticeStart', {}, MEMBER);
ok(
  m.status === 200,
  'member direct start (backend does not know admin policy)',
  m.status,
);
const mRun = m.json.run,
  mQ = mRun.question;
const steal = await ud(`${P}/choice`, {
  token: 'admintoken',
  method: 'POST',
  body: {
    runId: mRun.runId,
    questionId: mQ.id,
    selectedOptionId: answers.get(mQ.id),
  },
});
ok(
  steal.status === 404,
  'admin cannot answer member run via UglyDex',
  steal.status,
);
const stealAdv = await advance(mRun.runId, 'abandon');
ok(stealAdv.status === 404, 'admin cannot abandon member run', stealAdv.status);
const stealDirect = await direct(
  'insquigniationPracticeChoice',
  {
    runId: mRun.runId,
    questionId: mQ.id,
    selectedOptionId: answers.get(mQ.id),
  },
  { sub: ADMIN.sub, dsc: MEMBER.dsc },
);
ok(
  stealDirect.status === 404,
  'same dsc different sub cannot touch run',
  stealDirect.status,
);
const stealDirect2 = await direct(
  'insquigniationPracticeChoice',
  {
    runId: mRun.runId,
    questionId: mQ.id,
    selectedOptionId: answers.get(mQ.id),
  },
  { sub: MEMBER.sub, dsc: ADMIN.dsc },
);
ok(
  stealDirect2.status === 404,
  'same sub different dsc cannot touch run',
  stealDirect2.status,
);
ok(
  (
    await direct(
      'insquigniationPracticeAdvance',
      { runId: mRun.runId, action: 'abandon' },
      MEMBER,
    )
  ).status === 200,
  'owner can abandon own run',
);

// ---- G. direct backend hostile requests ------------------------------------
ok(
  (await direct('status', undefined, ADMIN, {}, { noAuth: true })).status ===
    401,
  'direct no token -> 401',
);
const rp = await direct('status');
const replay = await fetch(ARCADE + OPERATIONS.status.path, {
  headers: { Authorization: rp.token },
});
ok(replay.status === 401, 'replayed token -> 401', replay.status);
ok(
  (
    await direct('status', undefined, ADMIN, {
      exp: Math.floor(Date.now() / 1000) - 1,
      iat: Math.floor(Date.now() / 1000) - 20,
    })
  ).status === 401,
  'expired token -> 401',
);
ok(
  (await direct('status', undefined, ADMIN, { aud: 'other' })).status === 401,
  'wrong audience -> 401',
);
ok(
  (await direct('status', undefined, ADMIN, { adm: false })).status === 401,
  'adm false -> 401',
);
ok(
  (
    await direct('insquigniationPracticeStart', {}, ADMIN, {
      bh: '0'.repeat(64),
    })
  ).status === 401,
  'body-hash mismatch -> 401',
);
ok(
  (await direct('insquigniationPracticeStart', {}, ADMIN, {}, { raw: '{ }' }))
    .status === 401,
  'body reformatted after signing -> 401',
);
ok(
  (
    await direct('insquigniationPracticeStart', {}, ADMIN, {
      op: 'insquigniationPracticeAdvance',
    })
  ).status === 401,
  'op/path mismatch -> 401',
);
ok(
  (await direct('insquigniationPracticeStart', { mode: 'reward' })).status ===
    400,
  'start with extra body key -> 400',
);
for (const p of [
  '/internal/uglydex/v1/wallet',
  '/api/test-arcade/state',
  '/api/test-arcade/exchange',
]) {
  const r = await fetch(ARCADE + p, {
    method: p.includes('exchange') ? 'POST' : 'GET',
  });
  ok([401, 404].includes(r.status), `direct unauthenticated ${p}`, r.status);
}
ok(
  (await fetch(ARCADE + '/api/test-arcade/state')).status === 404,
  'test arcade / economy disabled -> 404',
);
const w = await direct('walletStatus');
ok(
  w.status === 200 && w.json.available === false,
  'real backend wallet op: available:false',
  JSON.stringify(w.json),
);
const sm = await direct('insquigniationSummary');
ok(
  sm.status === 200 && 'runs' in sm.json,
  'real summary op 200',
  JSON.stringify(sm.json),
);
const st = await direct('status');
ok(
  st.json.exchange === 'disabled' && st.json.testWallet === false,
  'backend status: exchange disabled',
);
for (const p of ['/', '/health', '/api/config', '/api/leaderboard']) {
  const r = await fetch(ARCADE + p);
  ok(r.status < 500, `legacy ${p} still serves`, r.status);
}

// ---- H. Maw practice + pages -----------------------------------------------
const sp = await ud('/api/arcade/maw/practice/spin', {
  token: 'admintoken',
  method: 'POST',
  body: { bet: 25 },
});
ok(
  sp.status === 200 && !/"balance"\s*:\s*[1-9]/.test(sp.text),
  'maw practice spin 200, no balance',
  sp.status,
);
noSecrets(sp, 'maw spin');
const spBad = await ud('/api/arcade/maw/practice/spin', {
  token: 'admintoken',
  method: 'POST',
  body: { bet: 25, practice: false, mode: 'reward' },
});
ok(spBad.status === 400, 'maw spin with extra keys -> 400', spBad.status);
const stt = await ud('/api/arcade/status', { token: 'admintoken' });
ok(
  stt.json?.available === true && stt.json.service.exchange === 'disabled',
  'status via UglyDex',
);
const page = await ud('/arcade/insquigniation', { token: 'admintoken' });
ok(
  page.status === 200 && /Runs played/.test(page.text),
  'summary rendered (server-side)',
);
const wal = await ud('/arcade/wallet', { token: 'admintoken' });
ok(/unavailable/i.test(wal.text), 'wallet shows unavailable', '');
noSecrets(page, 'insquigniation page');
noSecrets(wal, 'wallet page');
ok(
  !/(\.next|\/internal\/uglydex|127\.0\.0\.1:9099)/.test(
    page.text.replace(/<script[^>]*src=[^>]*><\/script>/g, ''),
  ),
  'page source has no upstream address',
);

// ---- I. timeout (real 60 s timer) ------------------------------------------
if (process.argv.includes('--timeout')) {
  await reset();
  s = await start();
  run = s.json.run;
  await new Promise((r) => setTimeout(r, 61000));
  const t = await choice(run.runId, run.question.id, null);
  ok(
    t.status === 200 &&
      t.json.feedback?.timedOut === true &&
      t.json.final === true,
    'timeout answer -> timedOut + final',
    JSON.stringify(t.json),
  );
}
await reset();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
