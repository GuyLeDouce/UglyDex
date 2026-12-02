import 'server-only';
import { z } from 'zod';

/**
 * Arcade bridge configuration. Default OFF: every value must be explicitly set.
 * Variable names only are documented; values are never logged.
 */
const schema = z.object({
  ARCADE_BRIDGE_ENABLED: z.literal('1'),
  ARCADE_SERVICE_ORIGIN: z.string().url(),
  ARCADE_BRIDGE_KEY_ID: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/),
  ARCADE_BRIDGE_SECRET: z.string().min(32),
  ARCADE_BRIDGE_AUDIENCE: z
    .string()
    .regex(/^[A-Za-z0-9_.:-]{1,64}$/)
    .default('ugly-arcade'),
});

export type ArcadeConfig = {
  origin: string;
  keyId: string;
  secret: string;
  audience: string;
};

export function arcadeConfig(
  env: Record<string, string | undefined> = process.env,
): ArcadeConfig | null {
  const r = schema.safeParse(env);
  if (!r.success) return null;
  const u = new URL(r.data.ARCADE_SERVICE_ORIGIN);
  const local = ['localhost', '127.0.0.1'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(local && env.NODE_ENV !== 'production'))
    return null;
  if (u.username || u.password || u.search || u.hash || u.pathname !== '/')
    return null;
  return {
    origin: u.origin,
    keyId: r.data.ARCADE_BRIDGE_KEY_ID,
    secret: r.data.ARCADE_BRIDGE_SECRET,
    audience: r.data.ARCADE_BRIDGE_AUDIENCE,
  };
}

/** Safe, non-secret flag names that are set/unset (never values). */
export function arcadeConfigStatus(
  env: Record<string, string | undefined> = process.env,
) {
  return Object.fromEntries(
    [
      'ARCADE_BRIDGE_ENABLED',
      'ARCADE_SERVICE_ORIGIN',
      'ARCADE_BRIDGE_KEY_ID',
      'ARCADE_BRIDGE_SECRET',
      'ARCADE_BRIDGE_AUDIENCE',
    ].map((k) => [k, !!env[k]]),
  );
}
