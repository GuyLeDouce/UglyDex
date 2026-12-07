import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EconomyTestQuote } from '@/domain/arcade-economy-test';

const owner = {
  collectorId: '11111111-1111-4111-8111-111111111111',
  discordId: '333333333333333333',
};
const realm = 'c'.repeat(24);
const currency = 'd'.repeat(24);
const sender = 'a'.repeat(24);
const recipient = 'b'.repeat(24);
const commit = 'e'.repeat(40);
const quoteId = '22222222-2222-4222-8222-222222222222';
const m = vi.hoisted(() => ({
  access: vi.fn(),
  db: vi.fn(),
  read: vi.fn(),
  binding: vi.fn(),
  alignment: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/server/db', () => ({ db: m.db }));
vi.mock('@/server/arcade-bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/arcade-bridge')>()),
  arcadeAdminAccess: m.access,
}));
vi.mock('@/server/deployment', () => ({ assertDeploymentBinding: m.binding }));
vi.mock('@/server/launch', () => ({
  launchContext: () => ({ commit: 'e'.repeat(40) }),
}));
vi.mock('@/server/drip-alignment-revalidation', () => ({
  priorDripBindings: m.alignment,
}));
vi.mock('@/server/drip-sync', () => ({
  dripRead: m.read,
  dripConfig: () => ({
    DRIP_REALM_ID: 'c'.repeat(24),
    DRIP_REALM_POINT_ID: 'd'.repeat(24),
    DRIP_MAX_RPM: 6,
  }),
}));
import { runEconomyTest } from '@/server/arcade-economy-test';

type RecordRow = {
  id: string;
  subject: string;
  actor: string;
  action: string;
  detail: unknown;
  createdAt: Date;
};
let rows: RecordRow[];
let budget: {
  alignmentCommit: string;
  month: string;
  monthRequests: number;
  nextRequestAt: Date;
};
const subject = 'arcade-economy-test-v1:' + realm + ':' + currency;
const request = {
  action: 'send',
  quoteId,
  confirmation: 'SEND 10 CHARM',
  reviewed: true,
} as const;
const fetcher = vi.fn<typeof fetch>();
const env = { ...process.env };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', fetcher);
  process.env.ARCADE_ECONOMY_TEST_ENABLED = '1';
  process.env.ARCADE_ECONOMY_TEST_WRITE_API_KEY = 'fixture-not-a-real-key';
  process.env.ARCADE_ECONOMY_TEST_RECIPIENT_DRIP_ID = recipient;
  m.access.mockResolvedValue(owner);
  m.binding.mockResolvedValue(undefined);
  m.alignment.mockReturnValue({ verified: true });
  const quote: EconomyTestQuote = {
    leg: 'out',
    ownerDiscord: owner.discordId,
    ownerMember: sender,
    recipientMember: recipient,
    realm,
    currency,
    commit,
    ownerBalance: '100',
    recipientBalance: '20',
    expiresAt: new Date(Date.now() + 120000).toISOString(),
  };
  rows = [
    {
      id: quoteId,
      subject,
      actor: 'collector:' + owner.collectorId,
      action: 'ECONOMY_TEST_QUOTE_OUT',
      detail: quote,
      createdAt: new Date(),
    },
  ];
  budget = {
    alignmentCommit: commit,
    month: new Date().toISOString().slice(0, 7),
    monthRequests: 0,
    nextRequestAt: new Date(0),
  };
  const audit = {
    findMany: vi.fn(
      async ({
        where,
      }: {
        where: { action: { in: string[] }; subject: string };
      }) =>
        rows.filter(
          (r) =>
            r.subject === where.subject && where.action.in.includes(r.action),
        ),
    ),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      rows.find((r) => r.id === where.id),
    ),
    create: vi.fn(
      async ({ data }: { data: Omit<RecordRow, 'id' | 'createdAt'> }) => {
        const row = {
          ...data,
          id: 'audit-' + rows.length,
          createdAt: new Date(),
        };
        rows.push(row);
        return row;
      },
    ),
  };
  const store = {
    operationalAudit: audit,
    collector: { findUnique: async () => ({ discordTrackingConsent: true }) },
    dripIdentity: {
      findUnique: async () => ({
        status: 'RESOLVED',
        dripMemberId: sender,
        source: 'EXACT_DISCORD_CREDENTIAL',
      }),
    },
    dripSyncState: {
      findUnique: async () => budget,
      findUniqueOrThrow: async () => budget,
      update: vi.fn(async ({ data }: { data: Partial<typeof budget> }) => {
        Object.assign(budget, data);
      }),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    $executeRaw: async () => 0,
  };
  m.db.mockReturnValue({
    ...store,
    $transaction: async (fn: (tx: typeof store) => unknown) => fn(store),
  });
  fetcher.mockImplementation(async () => {
    expect(rows.some((r) => r.action === 'ECONOMY_TEST_ARM_OUT')).toBe(true);
    return new Response(
      JSON.stringify({
        id: 'provider-response',
        senderId: sender,
        recipientId: recipient,
        currencyId: currency,
        balance: 90,
      }),
      { status: 200 },
    );
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of [
    'ARCADE_ECONOMY_TEST_ENABLED',
    'ARCADE_ECONOMY_TEST_WRITE_API_KEY',
    'ARCADE_ECONOMY_TEST_RECIPIENT_DRIP_ID',
  ]) {
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
});

describe('standalone live-request safeguard with mocked DRIP', () => {
  it('does not send while disabled', async () => {
    process.env.ARCADE_ECONOMY_TEST_ENABLED = '0';
    await expect(runEconomyTest(owner, request)).rejects.toThrow(
      'TEST_DISABLED',
    );
    expect(fetcher).not.toHaveBeenCalled();
    expect(rows).toHaveLength(1);
  });
  it('does not arm or send while shared budget is unavailable', async () => {
    budget.nextRequestAt = new Date(Date.now() + 60000);
    await expect(runEconomyTest(owner, request)).rejects.toThrow(
      'DRIP_BUDGET_WAIT',
    );
    expect(fetcher).not.toHaveBeenCalled();
    expect(rows).toHaveLength(1);
  });
  it('arms before sending exactly one scoped request and rejects repeat', async () => {
    const result = await runEconomyTest(owner, request);
    expect(result.status).toBe('outstanding');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe(
      'https://api.drip.re/api/v1/realms/' +
        realm +
        '/members/' +
        sender +
        '/transfer',
    );
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      method: 'PATCH',
      redirect: 'error',
      body: JSON.stringify({
        amount: 10,
        recipientId: recipient,
        currencyId: currency,
      }),
    });
    await expect(runEconomyTest(owner, request)).rejects.toThrow(
      'QUOTE_INVALID_OR_ALREADY_USED',
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('never retries a request with unknown outcome', async () => {
    fetcher.mockRejectedValueOnce(Error('connection interrupted'));
    await expect(runEconomyTest(owner, request)).rejects.toThrow(
      'TRANSFER_OUTCOME_REVIEW_REQUIRED',
    );
    expect((await runEconomyTest(owner, { action: 'inspect' })).status).toBe(
      'review_required',
    );
    await expect(runEconomyTest(owner, request)).rejects.toThrow(
      'QUOTE_INVALID_OR_ALREADY_USED',
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe('owner-reviewed dashboard evidence is not a transfer acknowledgment', () => {
  const evidence = {
    action: 'record_dashboard',
    reviewed: true,
    transactionId: 'f'.repeat(24),
  } as const;

  it('rejects evidence before an attempt and during the review hold', async () => {
    await expect(runEconomyTest(owner, evidence)).rejects.toThrow(
      'TEST_STATE_BLOCKED',
    );
    fetcher.mockRejectedValueOnce(Error('connection interrupted'));
    await expect(runEconomyTest(owner, request)).rejects.toThrow(
      'TRANSFER_OUTCOME_REVIEW_REQUIRED',
    );
    await expect(runEconomyTest(owner, evidence)).rejects.toThrow(
      'DASHBOARD_REVIEW_BLOCKED',
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('records evidence once while keeping outbound and return locked', async () => {
    fetcher.mockRejectedValueOnce(Error('connection interrupted'));
    await expect(runEconomyTest(owner, request)).rejects.toThrow(
      'TRANSFER_OUTCOME_REVIEW_REQUIRED',
    );
    const arm = rows.find((r) => r.action === 'ECONOMY_TEST_ARM_OUT')!;
    arm.createdAt = new Date(Date.now() - 6 * 60000);
    process.env.ARCADE_ECONOMY_TEST_ENABLED = '0';
    const result = await runEconomyTest(owner, evidence);
    expect(result).toMatchObject({
      status: 'review_required',
      dashboardReview: { transactionId: evidence.transactionId },
    });
    await runEconomyTest(owner, evidence);
    expect(
      rows.filter((r) => r.action === 'ECONOMY_TEST_DASHBOARD_REVIEW_OUT'),
    ).toHaveLength(1);
    await expect(
      runEconomyTest(owner, { ...evidence, transactionId: '1'.repeat(24) }),
    ).rejects.toThrow('DASHBOARD_REVIEW_BLOCKED');
    process.env.ARCADE_ECONOMY_TEST_ENABLED = '1';
    await expect(runEconomyTest(owner, request)).rejects.toThrow(
      'QUOTE_INVALID_OR_ALREADY_USED',
    );
    await expect(
      runEconomyTest(owner, { action: 'prepare', leg: 'return' }),
    ).rejects.toThrow('TEST_STATE_BLOCKED');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(m.read).not.toHaveBeenCalled();
    expect(rows.some((r) => r.action === 'ECONOMY_TEST_ACK_OUT')).toBe(false);
  });
});

describe('sanitized provider response diagnostics', () => {
  it('records a matching complete wrapped response with exact numeric balance', async () => {
    fetcher.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 'provider-response',
            senderId: sender,
            recipientId: recipient,
            currencyId: currency,
            balance: 90,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const result = await runEconomyTest(owner, request);
    expect(result).toMatchObject({
      status: 'outstanding',
      lastDiagnostic: {
        stage: 'acknowledged',
        httpStatus: 200,
        receiptShape: { shape: 'wrapped' },
      },
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([
    { status: 202, body: '{"success":true}', stage: 'http' },
    { status: 204, body: null, stage: 'http' },
    {
      status: 403,
      body: '{"error":"private-provider-message"}',
      stage: 'http',
    },
    { status: 200, body: '', stage: 'response_body' },
    { status: 200, body: 'not-json', stage: 'response_json' },
    {
      status: 200,
      body: '{"success":true,"secret":"private-provider-message"}',
      stage: 'receipt_validation',
    },
  ])(
    'keeps HTTP $status outcomes locked at $stage',
    async ({ status, body, stage }) => {
      fetcher.mockResolvedValueOnce(new Response(body, { status }));
      await expect(runEconomyTest(owner, request)).rejects.toThrow(
        'TRANSFER_OUTCOME_REVIEW_REQUIRED',
      );
      const result = await runEconomyTest(owner, { action: 'inspect' });
      expect(result).toMatchObject({
        status: 'review_required',
        lastDiagnostic: { stage, httpStatus: status },
      });
      expect(JSON.stringify(rows)).not.toContain('private-provider-message');
      expect(JSON.stringify(rows)).not.toContain('fixture-not-a-real-key');
      await expect(runEconomyTest(owner, request)).rejects.toThrow(
        'QUOTE_INVALID_OR_ALREADY_USED',
      );
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(rows.some((row) => row.action === 'ECONOMY_TEST_ACK_OUT')).toBe(
        false,
      );
    },
  );

  it('records a network error without storing its raw message', async () => {
    fetcher.mockRejectedValueOnce(Error('private-provider-message'));
    await expect(runEconomyTest(owner, request)).rejects.toThrow(
      'TRANSFER_OUTCOME_REVIEW_REQUIRED',
    );
    expect(await runEconomyTest(owner, { action: 'inspect' })).toMatchObject({
      status: 'review_required',
      lastDiagnostic: { stage: 'network', httpStatus: null },
    });
    expect(JSON.stringify(rows)).not.toContain('private-provider-message');
  });

  it('records a failed post-arm identity recheck without sending', async () => {
    m.access.mockResolvedValueOnce(owner).mockResolvedValueOnce(null);
    await expect(runEconomyTest(owner, request)).rejects.toThrow(
      'TRANSFER_OUTCOME_REVIEW_REQUIRED',
    );
    expect(await runEconomyTest(owner, { action: 'inspect' })).toMatchObject({
      status: 'review_required',
      lastDiagnostic: { stage: 'pre_send', httpStatus: null },
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('preserves the arm if persisting a valid acknowledgment fails', async () => {
    fetcher.mockImplementationOnce(async () => {
      m.db().operationalAudit.create.mockRejectedValueOnce(
        Error('private-db-error'),
      );
      return new Response(
        JSON.stringify({
          id: 'provider-response',
          senderId: sender,
          recipientId: recipient,
          currencyId: currency,
          balance: 90,
        }),
        { status: 200 },
      );
    });
    await expect(runEconomyTest(owner, request)).rejects.toThrow(
      'TRANSFER_OUTCOME_REVIEW_REQUIRED',
    );
    expect(await runEconomyTest(owner, { action: 'inspect' })).toMatchObject({
      status: 'review_required',
      lastDiagnostic: { stage: 'audit_write', httpStatus: 200 },
    });
    expect(JSON.stringify(rows)).not.toContain('private-db-error');
    await expect(runEconomyTest(owner, request)).rejects.toThrow(
      'QUOTE_INVALID_OR_ALREADY_USED',
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('reports the current shared budget without touching the provider', async () => {
    budget.nextRequestAt = new Date(Date.now() + 60000);
    expect(await runEconomyTest(owner, { action: 'inspect' })).toMatchObject({
      budgetAvailable: false,
      nextRequestAt: budget.nextRequestAt.toISOString(),
    });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
