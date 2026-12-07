import 'server-only';
import { z } from 'zod';
import {
  economyTestAmount,
  economyTestId,
  economyTestQuote,
  economyTestStatus,
  canSendTest,
  matchesOutgoingObservation,
  matchesRestoredObservation,
  validateTestReceipt,
  summarizeTestReceipt,
  transferDiagnosticSchema,
  type TransferDiagnostic,
  type EconomyTestQuote,
  type EconomyTestCommand,
  type TestLeg,
} from '@/domain/arcade-economy-test';
import { DRIP_MONTHLY_BUDGET, dripBudget } from '@/domain/charm';
import {
  DRIP_BASE,
  exactDripMembers,
  parseDripJson,
  rateHeaders,
} from '@/integrations/drip';
import {
  arcadeAdminAccess,
  readCapped,
  type ArcadeAccess,
} from './arcade-bridge';
import { db } from './db';
import { dripConfig, dripRead } from './drip-sync';
import { assertDeploymentBinding } from './deployment';
import { launchContext } from './launch';
import { priorDripBindings } from './drip-alignment-revalidation';

const verifiedSources = new Set([
  'VERIFIED_WALLET_LINK',
  'EXACT_DRIP_CREDENTIAL',
  'EXACT_DISCORD_CREDENTIAL',
]);
const searchSchema = z.object({
  data: z.array(z.unknown()).length(2),
  meta: z.object({ totalPages: z.number().int().optional() }).optional(),
});
const actionFor = (prefix: string, leg: TestLeg) =>
  'ECONOMY_TEST_' + prefix + '_' + leg.toUpperCase();

function config() {
  const c = dripConfig();
  const recipient = process.env.ARCADE_ECONOMY_TEST_RECIPIENT_DRIP_ID ?? '';
  const key = process.env.ARCADE_ECONOMY_TEST_WRITE_API_KEY ?? '';
  return {
    realm: c.DRIP_REALM_ID,
    currency: c.DRIP_REALM_POINT_ID,
    recipient,
    key,
    rpm: c.DRIP_MAX_RPM,
    subject:
      'arcade-economy-test-v1:' + c.DRIP_REALM_ID + ':' + c.DRIP_REALM_POINT_ID,
    enabled: process.env.ARCADE_ECONOMY_TEST_ENABLED === '1',
  };
}
type Config = ReturnType<typeof config>;

function fail(code: string): never {
  throw Error(code);
}

async function verifiedOwner(access: ArcadeAccess, c: Config) {
  await assertDeploymentBinding();
  const current = await arcadeAdminAccess();
  if (
    current?.collectorId !== access.collectorId ||
    current.discordId !== access.discordId
  )
    fail('OWNER_SESSION_REQUIRED');
  const [collector, identity, state] = await Promise.all([
    db().collector.findUnique({
      where: { id: access.collectorId },
      select: { discordTrackingConsent: true },
    }),
    db().dripIdentity.findUnique({
      where: {
        realmId_collectorId: {
          realmId: c.realm,
          collectorId: access.collectorId,
        },
      },
    }),
    db().dripSyncState.findUnique({ where: { realmId: c.realm } }),
  ]);
  if (!collector?.discordTrackingConsent) fail('CONSENT_REQUIRED');
  const commit = launchContext().commit;
  if (
    commit === 'unknown' ||
    !state ||
    state.alignmentCommit !== commit ||
    !priorDripBindings(state, { realm: c.realm, currency: c.currency })
  )
    fail('ALIGNMENT_REQUIRED');
  if (
    !identity ||
    identity.status !== 'RESOLVED' ||
    !identity.dripMemberId ||
    !economyTestId.test(identity.dripMemberId) ||
    !verifiedSources.has(identity.source)
  )
    fail('VERIFIED_DRIP_MEMBER_REQUIRED');
  if (
    !economyTestId.test(c.recipient) ||
    c.recipient.toLowerCase() === identity.dripMemberId.toLowerCase()
  )
    fail('DISTINCT_TEST_RECIPIENT_REQUIRED');
  return { member: identity.dripMemberId, commit };
}

async function observe(access: ArcadeAccess, c: Config, leg: TestLeg) {
  const owner = await verifiedOwner(access, c);
  const response = await dripRead((reader) =>
    reader.searchMembersByDripId([owner.member, c.recipient]),
  );
  const body = searchSchema.parse(response.body);
  if ((body.meta?.totalPages ?? 1) > 1) fail('MEMBER_LOOKUP_AMBIGUOUS');
  const [from, to] = exactDripMembers(
    body.data,
    [owner.member, c.recipient],
    c.currency,
  );
  if (
    from.status !== 'RESOLVED' ||
    to.status !== 'RESOLVED' ||
    from.balance === null ||
    to.balance === null
  )
    fail('EXACT_BALANCES_REQUIRED');
  const checked = await verifiedOwner(access, c);
  if (checked.member !== owner.member || checked.commit !== owner.commit)
    fail('IDENTITY_CHANGED');
  return economyTestQuote.parse({
    leg,
    ownerDiscord: access.discordId,
    ownerMember: owner.member,
    recipientMember: c.recipient,
    realm: c.realm,
    currency: c.currency,
    commit: owner.commit,
    ownerBalance: from.balance,
    recipientBalance: to.balance,
    expiresAt: new Date(Date.now() + 120000).toISOString(),
  });
}

const armActions = [
  'ECONOMY_TEST_ARM_OUT',
  'ECONOMY_TEST_ACK_OUT',
  'ECONOMY_TEST_ARM_RETURN',
  'ECONOMY_TEST_ACK_RETURN',
];
async function records(c: Config) {
  return db().operationalAudit.findMany({
    where: { subject: c.subject, action: { in: armActions } },
    orderBy: { createdAt: 'asc' },
    select: { action: true, detail: true, createdAt: true },
  });
}

const dashboardAction = 'ECONOMY_TEST_DASHBOARD_REVIEW_OUT';
const dashboardSchema = z.object({
  transactionId: z.string().regex(economyTestId),
  source: z.literal('OWNER_REVIEWED_DRIP_DASHBOARD'),
  armedAt: z.string().datetime(),
});

async function recordDashboardReview(
  access: ArcadeAccess,
  c: Config,
  cmd: Extract<EconomyTestCommand, { action: 'record_dashboard' }>,
) {
  await assertDeploymentBinding();
  const current = await arcadeAdminAccess();
  if (
    current?.collectorId !== access.collectorId ||
    current.discordId !== access.discordId
  )
    fail('OWNER_SESSION_REQUIRED');
  await db().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${c.subject},0))`;
    const rows = await tx.operationalAudit.findMany({
      where: {
        subject: c.subject,
        action: { in: [...armActions, dashboardAction] },
      },
    });
    const arms = rows.filter((r) => armActions.includes(r.action));
    if (arms.length !== 1 || arms[0].action !== 'ECONOMY_TEST_ARM_OUT')
      fail('TEST_STATE_BLOCKED');
    const arm = arms[0];
    const prior = economyTestQuote.parse(arm.detail);
    if (
      prior.ownerDiscord !== access.discordId ||
      prior.realm !== c.realm ||
      prior.currency !== c.currency ||
      prior.recipientMember !== c.recipient ||
      Date.now() - +arm.createdAt < 5 * 60000
    )
      fail('DASHBOARD_REVIEW_BLOCKED');
    const existing = rows.find((r) => r.action === dashboardAction);
    const transactionId = cmd.transactionId.toLowerCase();
    if (existing) {
      if (
        dashboardSchema.parse(existing.detail).transactionId !== transactionId
      )
        fail('DASHBOARD_REVIEW_BLOCKED');
      return;
    }
    await tx.operationalAudit.create({
      data: {
        actor: 'collector:' + access.collectorId,
        subject: c.subject,
        action: dashboardAction,
        detail: {
          transactionId,
          source: 'OWNER_REVIEWED_DRIP_DASHBOARD',
          armedAt: arm.createdAt.toISOString(),
          amount: economyTestAmount,
          direction: 'OWNER_TO_TREASURY',
          senderMember: prior.ownerMember,
          recipientMember: prior.recipientMember,
          currency: prior.currency,
          realm: prior.realm,
        },
      },
    });
  });
  // This is evidence, not an API acknowledgment. It must never unlock a send.
  return economyTestView(access);
}

function safeQuote(q: EconomyTestQuote, quoteId: string) {
  return {
    quoteId,
    leg: q.leg,
    amount: economyTestAmount,
    ownerBalance: q.ownerBalance,
    recipientBalance: q.recipientBalance,
    recipientMember: q.recipientMember,
    expiresAt: q.expiresAt,
    confirmation: q.leg === 'out' ? 'SEND 10 CHARM' : 'RETURN 10 CHARM',
  };
}

export async function economyTestView(access: ArcadeAccess) {
  const c = config();
  const rows = await records(c);
  // The single diagnostic is bound to the configured realm/currency, not a
  // profile UUID that may change during an account merge.
  const initial = rows.find((r) => r.action === 'ECONOMY_TEST_ARM_OUT');
  const prior = economyTestQuote.safeParse(initial?.detail);
  const sameOwner =
    !initial || (prior.success && prior.data.ownerDiscord === access.discordId);
  const reviewRows =
    sameOwner && initial
      ? await db().operationalAudit.findMany({
          where: { subject: c.subject, action: { in: [dashboardAction] } },
          select: { action: true, detail: true, createdAt: true },
        })
      : [];
  const review = dashboardSchema.safeParse(reviewRows[0]?.detail);
  const state = await db().dripSyncState.findUnique({
    where: { realmId: c.realm },
    select: { month: true, monthRequests: true, nextRequestAt: true },
  });
  const now = new Date();
  const budgetAvailable = state ? dripBudget(state, now, c.rpm).allowed : false;
  const monthlyBudgetExhausted =
    !!state &&
    state.month === now.toISOString().slice(0, 7) &&
    state.monthRequests >= DRIP_MONTHLY_BUDGET;
  const failureRows =
    sameOwner && initial
      ? await db().operationalAudit.findMany({
          where: {
            subject: c.subject,
            action: {
              in: [
                'ECONOMY_TEST_DIAGNOSTIC_OUT',
                'ECONOMY_TEST_DIAGNOSTIC_RETURN',
              ],
            },
          },
          orderBy: { createdAt: 'desc' },
          take: 2,
          select: { detail: true, createdAt: true },
        })
      : [];
  const diagnosticRows = [
    ...failureRows,
    ...rows
      .filter((row) => row.action.startsWith('ECONOMY_TEST_ACK_'))
      .map((row) => ({
        createdAt: row.createdAt,
        detail:
          row.detail &&
          typeof row.detail === 'object' &&
          !Array.isArray(row.detail)
            ? row.detail.diagnostic
            : null,
      })),
  ].sort((a, b) => +b.createdAt - +a.createdAt);
  const diagnostic = sameOwner
    ? transferDiagnosticSchema.safeParse(diagnosticRows[0]?.detail)
    : null;
  return {
    nextRequestAt: state?.nextRequestAt.toISOString() ?? null,
    budgetAvailable,
    monthlyBudgetExhausted,
    lastDiagnostic: diagnostic?.success ? diagnostic.data : null,
    dashboardReview: review.success ? review.data : null,
    enabled: c.enabled,
    recipientConfigured: economyTestId.test(c.recipient),
    writerConfigured: !!c.key,
    amount: economyTestAmount,
    status: sameOwner
      ? economyTestStatus(rows.map((r) => r.action))
      : 'review_required',
    records: sameOwner
      ? [...rows, ...reviewRows].map((r) => ({
          action: r.action,
          time: r.createdAt.toISOString(),
        }))
      : [],
  };
}

async function prepare(access: ArcadeAccess, c: Config, leg: TestLeg) {
  const rows = await records(c);
  const status = economyTestStatus(rows.map((r) => r.action));
  if (leg === 'return' ? status !== 'outstanding' : status !== 'not_started')
    fail('TEST_STATE_BLOCKED');
  const q = await observe(access, c, leg);
  if (!canSendTest(q)) fail('INSUFFICIENT_TEST_BALANCE');
  if (leg === 'return') {
    const prior = economyTestQuote.parse(
      rows.find((r) => r.action === 'ECONOMY_TEST_ARM_OUT')?.detail,
    );
    if (!matchesOutgoingObservation(prior, q))
      fail('BALANCE_RECONCILIATION_REQUIRED');
  }
  const row = await db().operationalAudit.create({
    data: {
      actor: 'collector:' + access.collectorId,
      subject: c.subject,
      action: actionFor('QUOTE', leg),
      detail: q,
    },
  });
  return { quote: safeQuote(q, row.id), ...(await economyTestView(access)) };
}

async function send(
  access: ArcadeAccess,
  c: Config,
  command: Extract<EconomyTestCommand, { action: 'send' }>,
) {
  if (!c.enabled || !c.key) fail('TEST_DISABLED');
  const identity = await verifiedOwner(access, c);
  const q = await db().$transaction(async (tx) => {
    // One lifetime diagnostic per realm/currency; never reuse an armed leg.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${c.subject},0))`;
    const rows = await tx.operationalAudit.findMany({
      where: { subject: c.subject, action: { in: armActions } },
    });
    const quote = await tx.operationalAudit.findUnique({
      where: { id: command.quoteId },
    });
    const parsed = economyTestQuote.safeParse(quote?.detail);
    if (
      !parsed.success ||
      !quote ||
      quote.subject !== c.subject ||
      quote.actor !== 'collector:' + access.collectorId
    )
      fail('QUOTE_REQUIRED');
    const p = parsed.data;
    const status = economyTestStatus(rows.map((r) => r.action));
    if (
      quote.action !== actionFor('QUOTE', p.leg) ||
      (p.leg === 'out' ? status !== 'not_started' : status !== 'outstanding') ||
      command.confirmation !==
        (p.leg === 'out' ? 'SEND 10 CHARM' : 'RETURN 10 CHARM') ||
      p.ownerDiscord !== access.discordId ||
      p.ownerMember !== identity.member ||
      p.recipientMember !== c.recipient ||
      p.realm !== c.realm ||
      p.currency !== c.currency ||
      p.commit !== identity.commit ||
      Date.parse(p.expiresAt) <= Date.now() ||
      !canSendTest(p)
    )
      fail('QUOTE_INVALID_OR_ALREADY_USED');
    if (p.leg === 'return') {
      const before = economyTestQuote.parse(
        rows.find((r) => r.action === 'ECONOMY_TEST_ARM_OUT')?.detail,
      );
      if (!matchesOutgoingObservation(before, p))
        fail('BALANCE_RECONCILIATION_REQUIRED');
    }
    // Count this manually confirmed request in the same budget as read traffic.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'drip-budget:' + c.realm},0))`;
    const state = await tx.dripSyncState.findUniqueOrThrow({
      where: { realmId: c.realm },
    });
    if (state.alignmentCommit !== p.commit || !priorDripBindings(state, c))
      fail('ALIGNMENT_REQUIRED');
    const budget = dripBudget(state, new Date(), c.rpm);
    if (!budget.allowed) fail('DRIP_BUDGET_WAIT');
    await tx.dripSyncState.update({
      where: { realmId: c.realm },
      data: {
        month: budget.month,
        monthRequests: budget.monthRequests,
        nextRequestAt: budget.nextRequestAt,
        totalRequests: { increment: 1 },
      },
    });
    await tx.operationalAudit.create({
      data: {
        actor: 'collector:' + access.collectorId,
        subject: c.subject,
        action: actionFor('ARM', p.leg),
        detail: p,
      },
    });
    return p;
  });
  // The durable arm is committed before network I/O. Any crash or ambiguous
  // outcome leaves the leg blocked; no retry, alternate route or auto-return.
  const sender = q.leg === 'out' ? q.ownerMember : q.recipientMember;
  const recipient = q.leg === 'out' ? q.recipientMember : q.ownerMember;
  const diagnostic: TransferDiagnostic = {
    leg: q.leg,
    stage: 'pre_send',
    httpStatus: null,
    responseBytes: null,
    contentType: 'missing',
    receiptShape: null,
  };
  try {
    const current = config();
    const checked = await verifiedOwner(access, current);
    if (
      !current.enabled ||
      current.key !== c.key ||
      current.subject !== c.subject ||
      current.recipient !== c.recipient ||
      checked.member !== q.ownerMember ||
      checked.commit !== q.commit ||
      Date.parse(q.expiresAt) <= Date.now()
    )
      fail('TEST_CHANGED_AFTER_ARM');
    diagnostic.stage = 'network';
    const response = await fetch(
      DRIP_BASE + '/realms/' + c.realm + '/members/' + sender + '/transfer',
      {
        method: 'PATCH',
        redirect: 'error',
        cache: 'no-store',
        credentials: 'omit',
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: 'Bearer ' + c.key,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: economyTestAmount,
          recipientId: recipient,
          currencyId: c.currency,
        }),
      },
    );
    diagnostic.stage = 'http';
    diagnostic.httpStatus = response.status;
    const contentType = response.headers.get('content-type');
    diagnostic.contentType = !contentType
      ? 'missing'
      : contentType.toLowerCase().includes('json')
        ? 'json'
        : 'other';
    const rate = rateHeaders(response.headers);
    const backoff = Math.max(
      rate.retryAt ?? 0,
      response.status === 429 ? Date.now() + 60000 : 0,
      rate.remaining !== null && rate.remaining < 6
        ? (rate.resetAt ?? Date.now() + 60000)
        : 0,
    );
    if (backoff > Date.now())
      await db().dripSyncState.updateMany({
        where: { realmId: c.realm, nextRequestAt: { lt: new Date(backoff) } },
        data: { nextRequestAt: new Date(backoff) },
      });
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => {});
      fail('PROVIDER_ACK_REQUIRED');
    }
    diagnostic.stage = 'response_body';
    const raw = await readCapped(response, 65536);
    if (raw === null) fail('PROVIDER_ACK_REQUIRED');
    diagnostic.responseBytes = Buffer.byteLength(raw, 'utf8');
    if (!raw) fail('PROVIDER_ACK_REQUIRED');
    diagnostic.stage = 'response_json';
    const parsed = parseDripJson(raw);
    diagnostic.stage = 'receipt_validation';
    diagnostic.receiptShape = transferDiagnosticSchema.shape.receiptShape.parse(
      summarizeTestReceipt(parsed),
    );
    const receipt = validateTestReceipt(parsed, q);
    if (!receipt) fail('PROVIDER_RECEIPT_MISMATCH');
    diagnostic.stage = 'audit_write';
    await db().operationalAudit.create({
      data: {
        actor: 'collector:' + access.collectorId,
        subject: c.subject,
        action: actionFor('ACK', q.leg),
        detail: {
          ...receipt,
          amount: economyTestAmount,
          diagnostic: { ...diagnostic, stage: 'acknowledged' },
        },
      },
    });
  } catch {
    // Never save raw bodies, provider error messages, credentials or headers.
    // This audit record is not an acknowledgment and cannot unlock a leg.
    const safe = transferDiagnosticSchema.parse(diagnostic);
    try {
      await db().operationalAudit.create({
        data: {
          actor: 'collector:' + access.collectorId,
          subject: c.subject,
          action: actionFor('DIAGNOSTIC', q.leg),
          detail: safe,
        },
      });
    } catch {
      // If the database is unavailable, the durable arm still blocks replay.
      console.warn(
        JSON.stringify({ event: 'arcade.transfer_review', ...safe }),
      );
    }
    fail('TRANSFER_OUTCOME_REVIEW_REQUIRED');
  }
  return economyTestView(access);
}

export async function runEconomyTest(
  access: ArcadeAccess,
  cmd: EconomyTestCommand,
) {
  const c = config();
  if (cmd.action === 'inspect') {
    const view = await economyTestView(access);
    if (view.status !== 'complete') return view;
    const rows = await records(c);
    const prior = economyTestQuote.parse(
      rows.find((r) => r.action === 'ECONOMY_TEST_ARM_OUT')?.detail,
    );
    const current = await observe(access, c, 'return');
    const restored = matchesRestoredObservation(prior, current);
    await db().operationalAudit.create({
      data: {
        actor: 'collector:' + access.collectorId,
        subject: c.subject,
        action: 'ECONOMY_TEST_FINAL_OBSERVATION',
        detail: {
          ownerBalance: current.ownerBalance,
          recipientBalance: current.recipientBalance,
          restored,
        },
      },
    });
    return {
      ...view,
      restored,
      ownerBalance: current.ownerBalance,
      recipientBalance: current.recipientBalance,
    };
  }
  if (cmd.action === 'record_dashboard')
    return recordDashboardReview(access, c, cmd);
  if (cmd.action === 'prepare') return prepare(access, c, cmd.leg);
  return send(access, c, cmd);
}
