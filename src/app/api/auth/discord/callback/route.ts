import {
  nextAfterAuthentication,
  setDiscordTracking,
} from '@/server/onboarding';
import { cookies } from 'next/headers';
import { z } from 'zod';
import {
  requestAuthOrigin,
  authenticateDiscord,
  MergeConfirmationRequired,
  authHash,
  currentSession,
  oauthCookie,
  safeEqual,
  usableChallenge,
  rateLimit,
} from '@/server/auth';
import { transitionEnabled, legacyOrigin } from '@/domain/production-domains';
import { readEnv } from '@/server/env';
import { db } from '@/server/db';
import { discordId } from '@/domain/validation';
import { authError } from '@/server/http';
import {
  safeOAuthFailure,
  oauthRejection,
  discordRateLimitResponse,
} from '@/server/oauth-diagnostics';
export async function GET(request: Request) {
  let stage = 'challenge';
  let origin: string;
  try {
    origin = requestAuthOrigin(request);
  } catch (error) {
    return authError(error);
  }
  try {
    const env = readEnv(),
      params = new URL(request.url).searchParams,
      state = params.get('state'),
      code = params.get('code'),
      jar = await cookies(),
      cookie = jar.get(oauthCookie)?.value;
    if (
      !state ||
      state.length > 128 ||
      (!code && params.get('error') !== 'access_denied') ||
      (code !== null && code.length > 2048) ||
      !cookie ||
      !safeEqual(state, cookie)
    )
      throw new Error('INVALID_CHALLENGE');
    await rateLimit('oauth-callback', 'global', 100);
    const session = await currentSession(),
      challenge = await db().authChallenge.findUnique({
        where: { id: authHash(state) },
      });
    if (
      !challenge ||
      challenge.kind !== 'discord' ||
      !usableChallenge(challenge, session?.collectorId)
    )
      throw new Error('INVALID_CHALLENGE');
    // Existing in-flight challenges used a nullable consent marker.
    const oldFormat =
      challenge.message === null || challenge.message === 'TRACKING_CONSENT';
    const binding = oldFormat
      ? {
          origin: transitionEnabled()
            ? legacyOrigin
            : new URL(env.PUBLIC_BASE_URL).origin,
          trackingConsent: challenge.message === 'TRACKING_CONSENT',
        }
      : JSON.parse(challenge.message!);
    if (binding.origin !== origin) throw new Error('INVALID_CHALLENGE');
    const consumed = await db().authChallenge.updateMany({
      where: {
        id: challenge.id,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { consumedAt: new Date() },
    });
    if (consumed.count !== 1) throw new Error('INVALID_CHALLENGE');
    jar.delete(oauthCookie);
    if (params.get('error') === 'access_denied')
      return Response.redirect(
        `${origin}${session ? '/onboarding' : '/connect'}?error=DISCORD_DECLINED`,
        303,
      );
    if (!code) throw new Error('INVALID_CHALLENGE');
    stage = 'token_exchange';
    const response = await fetch('https://discord.com/api/v10/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: env.DISCORD_CLIENT_ID!,
        client_secret: env.DISCORD_CLIENT_SECRET!,
        grant_type: 'authorization_code',
        code,
        redirect_uri: origin + '/api/auth/discord/callback',
        code_verifier: challenge.subject,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 429)
      return discordRateLimitResponse(response, origin);
    if (!response.ok) {
      console.error(
        JSON.stringify({
          event: 'auth.discord_upstream_rejected',
          stage,
          status: response.status,
          code: await oauthRejection(response),
        }),
      );
      throw new Error('OAUTH_EXCHANGE_FAILED');
    }
    const token = z
      .object({ access_token: z.string() })
      .parse(await response.json());
    stage = 'identity_fetch';
    const userResponse = await fetch('https://discord.com/api/v10/users/@me', {
      headers: { Authorization: `Bearer ${token.access_token}` },
      signal: AbortSignal.timeout(10000),
      cache: 'no-store',
    });
    if (userResponse.status === 429)
      return discordRateLimitResponse(userResponse, origin);
    if (!userResponse.ok) throw new Error('OAUTH_IDENTITY_FAILED');
    const user = z
      .object({ id: discordId, username: z.string().max(100) })
      .parse(await userResponse.json());
    stage = 'identity_and_session';
    try {
      await authenticateDiscord(
        user.id,
        user.username,
        challenge.collectorId,
        binding.arcade === true,
      );
    } catch (error) {
      if (error instanceof MergeConfirmationRequired)
        return Response.redirect(
          `${origin}/settings/identity/merge?request=${encodeURIComponent(error.mergeRequestId)}`,
          303,
        );
      throw error;
    }
    const signedIn = await currentSession();
    if (binding.trackingConsent === true && signedIn)
      await setDiscordTracking(
        signedIn.collectorId,
        true,
        new Date(challenge.expiresAt.getTime() - 5 * 60_000),
      );
    const next =
      binding.marketplace === true
        ? '/marketplace'
        : binding.arcade === true
          ? '/arcade'
          : await nextAfterAuthentication(signedIn!.collectorId);
    return Response.redirect(`${origin}${next}`, 303);
  } catch (error) {
    if (error instanceof Error && error.message === 'WALLET_REQUIRED')
      return Response.redirect(`${origin}/connect?error=WALLET_REQUIRED`, 303);
    if (error instanceof Error && error.message === 'IDENTITY_REVIEW_REQUIRED')
      return Response.redirect(
        `${origin}/connect?error=IDENTITY_REVIEW_REQUIRED`,
        303,
      );
    console.error(
      JSON.stringify({
        event: 'auth.discord_callback_failed',
        stage,
        code: safeOAuthFailure(error),
      }),
    );
    return authError(error);
  }
}
