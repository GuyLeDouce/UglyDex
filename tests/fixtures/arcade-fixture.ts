import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { verifyArcadeToken } from '@/domain/arcade-contract';

/**
 * Fixture Arcade service implementing the v1 bridge contract and the legacy
 * /api/run response shapes, in memory, no payout. Used by tests and previews.
 */
const QS = [1, 2, 3, 3].map((tier, i) => ({
  id: `fx-${i + 1}`,
  tier,
  prompt: `Fixture question ${i + 1}: which is the ugliest?`,
  options: ['a', 'b', 'c', 'd'].map((id) => ({ id, text: `Option ${id}` })),
  correct: 'ab'[i % 2],
}));
const CHECKPOINTS = new Set([2]);
type Run = {
  runId: string;
  owner: string;
  status: string;
  index: number;
  dignity: number;
  correct: number;
  wrong: number;
  score: number;
  expires: number | null;
  answering: boolean;
};

export function startFixture(opts: {
  secret: string;
  port?: number;
  ttlMs?: number;
}) {
  const seen = new Set<string>();
  const runs = new Map<string, Run>();
  const log: string[] = [];
  const pub = (r: Run, q: unknown = null) => ({
    runId: r.runId,
    status: r.status,
    currentIndex: r.index,
    interviewLength: QS.length,
    dignityStart: 3,
    dignityRemaining: r.dignity,
    correctCount: r.correct,
    wrongCount: r.wrong,
    charmStack: r.score,
    charmFinal: r.status === 'active' ? 0 : r.score,
    rankTitle: 'Pretty Intern',
    resultType: r.status,
    question: q,
    mode: 'practice',
    payout: null,
    walletAddress: '0xleak',
  });
  const question = (r: Run) => {
    const q = QS[r.index];
    if (!q) return null;
    if (!r.expires) r.expires = Date.now() + (opts.ttlMs ?? 60000);
    return {
      id: q.id,
      tier: q.tier,
      tierLabel: 'Easy',
      progressNumber: r.index + 1,
      interviewLength: QS.length,
      category: 'fixture',
      imageKey: 'tierEasy',
      prompt: q.prompt,
      options: q.options,
      reward: 10 * (r.index + 1),
      timerSeconds: 60,
      startedAt: new Date().toISOString(),
      expiresAt: new Date(r.expires).toISOString(),
      flavorText: 'Fixture flavor.',
    };
  };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const send = (s: number, o: unknown) => {
        res.writeHead(s, { 'content-type': 'application/json' });
        res.end(JSON.stringify(o));
      };
      const tok = (req.headers.authorization ?? '').replace(
        'UglyDex-Bridge ',
        '',
      );
      const c = verifyArcadeToken(tok, opts.secret, {
        aud: 'ugly-arcade',
        kid: 'k1',
        method: req.method ?? '',
        path: req.url ?? '',
        body,
      });
      if (!c || seen.has(c.jti)) return send(401, {});
      seen.add(c.jti);
      log.push(c.op);
      const who = c.dsc + ':' + c.sub;
      const url = req.url ?? '';
      let input: Record<string, unknown> = {};
      try {
        input = body ? JSON.parse(body) : {};
      } catch {
        return send(400, {});
      }
      if (url.endsWith('/status'))
        return send(200, {
          contract: 1,
          service: 'fixture',
          exchange: 'disabled',
        });
      if (url.endsWith('/summary'))
        return send(200, { runs: 3, bestScore: 40, rank: 2 });
      const active = [...runs.values()].find(
        (r) => r.owner === who && r.status === 'active',
      );
      if (url.endsWith('/practice/active'))
        return send(200, {
          run: active ? pub(active, question(active)) : null,
        });
      if (url.endsWith('/practice/start')) {
        if (active) return send(409, { error: 'active' });
        const r: Run = {
          runId: randomUUID(),
          owner: who,
          status: 'active',
          index: 0,
          dignity: 3,
          correct: 0,
          wrong: 0,
          score: 0,
          expires: null,
          answering: false,
        };
        runs.set(r.runId, r);
        return send(200, { run: pub(r, question(r)) });
      }
      const r = runs.get(String(input.runId));
      if (!r || r.owner !== who || r.status !== 'active')
        return send(404, { error: 'none' });
      if (r.answering) return send(409, { error: 'busy' });
      if (url.endsWith('/practice/choice')) {
        const q = QS[r.index];
        if (input.questionId !== q.id || !r.expires)
          return send(409, { error: 'not current' });
        const timedOut = Date.now() > r.expires;
        const ok = !timedOut && input.selectedOptionId === q.correct;
        r.index += 1;
        r.expires = null;
        if (ok) {
          r.correct++;
          r.score += 10 * r.index;
        } else {
          r.wrong++;
          r.dignity--;
        }
        const feedback = {
          wasCorrect: ok,
          timedOut,
          roast: ok ? 'Fine.' : 'Wrong.',
          explanation: 'Fixture.',
          correctOptionId: q.correct,
          correctAnswerText: `Option ${q.correct}`,
          rewardAdded: ok ? 10 * r.index : 0,
          dignityLost: ok ? 0 : 1,
        };
        if (r.dignity <= 0 || r.index >= QS.length) {
          r.status = r.dignity <= 0 ? 'out_of_dignity' : 'completed';
          return send(200, {
            feedback,
            run: pub(r),
            final: true,
            endCopy: 'Interview over.',
          });
        }
        const can = ok && CHECKPOINTS.has(r.index);
        return send(200, {
          feedback,
          run: pub(r),
          nextAction: can ? 'cashout_or_continue' : 'continue',
          cashoutAvailable: can,
        });
      }
      if (url.endsWith('/practice/advance')) {
        if (input.action === 'cashout') {
          r.status = 'cashed_out';
          return send(200, {
            run: pub(r),
            final: true,
            endCopy: 'Cashed out.',
          });
        }
        if (input.action === 'abandon') {
          r.status = 'abandoned';
          r.score = 0;
          return send(200, { run: pub(r), final: true });
        }
        return send(200, { run: pub(r, question(r)) });
      }
      send(404, {});
    });
  });
  return new Promise<{
    origin: string;
    close: () => Promise<void>;
    log: string[];
    runs: Map<string, Run>;
  }>((ok) =>
    server.listen(opts.port ?? 0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port;
      ok({
        origin: `http://127.0.0.1:${port}`,
        log,
        runs,
        close: () =>
          new Promise((r) => {
            server.close(() => r());
            server.closeAllConnections();
          }),
      });
    }),
  );
}
