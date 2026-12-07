import { beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({
  guard: vi.fn(),
  apply: vi.fn(),
  view: vi.fn(),
  enabled: vi.fn(),
}));
vi.mock('@/server/arcade-http', () => ({
  arcadeApiGuard: m.guard,
  arcadeJson: (body: unknown, status = 200) => Response.json(body, { status }),
}));
vi.mock('@/server/arcade-practice-ledger', () => ({
  applyPracticeOperation: m.apply,
  practiceWalletView: m.view,
  persistentPracticeEnabled: m.enabled,
  PracticeLedgerError: class extends Error {},
}));
import { GET, POST } from '@/app/api/arcade/practice/wallet/route';
const owner = { collectorId: 'fixture', discordId: '333333333333333333' };
const url = 'https://uglydex.com/api/arcade/practice/wallet';
const req = (body: unknown) =>
  new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
beforeEach(() => {
  vi.resetAllMocks();
  m.guard.mockResolvedValue(owner);
  m.enabled.mockReturnValue(true);
  m.apply.mockResolvedValue({ practice: true, nonRedeemable: true });
  m.view.mockResolvedValue({ practice: true, nonRedeemable: true });
});
describe('owner-only persistent practice endpoint', () => {
  it('requires the existing owner guard on reads and writes', async () => {
    m.guard.mockResolvedValue(new Response(null, { status: 404 }));
    expect((await GET(new Request(url))).status).toBe(404);
    expect(
      (await POST(req({ kind: 'SPIN', revision: 0, bet: 25 }))).status,
    ).toBe(404);
    expect(m.apply).not.toHaveBeenCalled();
    expect(m.view).not.toHaveBeenCalled();
  });
  it('fails closed when disabled', async () => {
    m.enabled.mockReturnValue(false);
    expect(
      (await POST(req({ kind: 'SPIN', revision: 0, bet: 25 }))).status,
    ).toBe(503);
    expect(m.apply).not.toHaveBeenCalled();
  });
  it('rejects client state and redeemable operations', async () => {
    for (const payload of [
      { kind: 'SPIN', revision: 0, bet: 25, award: 500 },
      { kind: 'SPIN', revision: 0, bet: 25, state: { free: 60 } },
      { kind: 'FUND', revision: 0, amount: 1000, confirm: 'CHARM' },
      { kind: 'FUND', revision: 0, amount: 1000, confirm: 'PRACTICE_ONLY' },
      { kind: 'EXCHANGE', revision: 0, amount: 1000 },
    ])
      expect((await POST(req(payload))).status).toBe(400);
    expect(m.apply).not.toHaveBeenCalled();
  });
  it('passes only validated practice data with the server-verified owner', async () => {
    const payload = { kind: 'SPIN', revision: 0, bet: 25 };
    const request = req(payload);
    expect((await POST(request)).status).toBe(200);
    expect(m.guard).toHaveBeenCalledWith(request, true);
    expect(m.apply).toHaveBeenCalledWith(owner, payload);
  });
});
