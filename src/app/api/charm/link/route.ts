import { onboardingState, nextAfterAuthentication } from '@/server/onboarding';
import { z } from 'zod';
import { currentSession, rateLimit, requireOrigin } from '@/server/auth';
import { jsonBody } from '@/server/http';
import { verifyAndLinkDripMember } from '@/server/charm-link';

const inputSchema = z.union([
  z.strictObject({ automatic: z.literal(true) }),
  z.strictObject({
    dripUserId: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-f0-9]{24}$/i),
  }),
]);

export async function POST(request: Request) {
  try {
    requireOrigin(request);
    const session = await currentSession();
    if (!session)
      return Response.json(
        { error: 'Sign in required.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } },
      );
    const setup = await onboardingState(session.collectorId);
    if (
      !setup.walletVerified ||
      !setup.discordVerified ||
      setup.discordTrackingConsent !== true
    )
      return Response.json(
        {
          error:
            'Connect your wallet and Discord, then enable Discord activity tracking in Account connections.',
        },
        { status: 403 },
      );
    await rateLimit('charm-id-link', session.collectorId, 3);
    const parsed = inputSchema.safeParse(await jsonBody(request, 1024));
    if (!parsed.success)
      return Response.json(
        { error: 'Enter the 24-character DRIP ID from /mydrip.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } },
      );
    const input = parsed.data;
    const result = await verifyAndLinkDripMember(
      session.collectorId,
      'automatic' in input ? null : input.dripUserId,
      true,
    );
    return Response.json(
      {
        linked: true,
        balanceAvailable: result.balanceAvailable,
        next: await nextAfterAuthentication(session.collectorId),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    if (code === 'RATE_LIMITED')
      return Response.json(
        { error: 'Please wait before trying again.' },
        { status: 429, headers: { 'Cache-Control': 'no-store' } },
      );
    if (code === 'ORIGIN_REJECTED')
      return Response.json(
        { error: 'Request origin rejected.' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } },
      );
    if (code === 'DRIP_MEMBER_IDENTITY_UNVERIFIED')
      return Response.json(
        {
          error:
            'We couldn’t confirm a match. Run /mydrip in Squigs Discord with the same account you used here. If the ID still fails, ask support to check your wallet links.',
        },
        { status: 403, headers: { 'Cache-Control': 'no-store' } },
      );
    return Response.json(
      { error: 'DRIP verification is temporarily unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
