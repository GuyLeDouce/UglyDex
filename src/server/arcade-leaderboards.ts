import 'server-only';
import { Prisma } from '@/generated/prisma/client';
import { arcadePracticeOwner, type ArcadeAccess } from './arcade-bridge';
import { db } from './db';

export type Game = 'quiz' | 'maw' | 'hunt' | 'higher';

type WeeklyLeaderboards = {
  resetsAt: string;
  entries: {
    game: Game;
    rank: number;
    score: number;
    name: string | null;
    viewer: boolean;
  }[];
};

// Both the public standings and weekly prizes use this exact scoring window.
export function rankedArcadeWeek(practice: boolean, now: Date) {
  const quizRuns = practice
    ? Prisma.sql`"ArcadePracticeQuizRun"`
    : Prisma.sql`"ArcadeQuizRun"`;
  const mawRounds = practice
    ? Prisma.sql`"ArcadePracticeEntry"`
    : Prisma.sql`"ArcadeMawPilotRound"`;
  const mawFilter = practice ? Prisma.sql`AND m.kind = 'SPIN'` : Prisma.empty;

  return Prisma.sql`
    WITH local_cutoff AS (
      SELECT date_trunc('week', (${now.toISOString()}::timestamptz
        AT TIME ZONE 'America/Toronto') + interval '4 hours') - interval '4 hours' AS starts
    ), bounds AS (
      -- Game timestamps are stored as UTC without a PostgreSQL time zone.
      SELECT (starts AT TIME ZONE 'America/Toronto') AT TIME ZONE 'UTC' AS starts,
        (starts + interval '7 days') AT TIME ZONE 'America/Toronto' AS resets
      FROM local_cutoff
    ), results AS (
      SELECT 'quiz' AS game, q."ownerId", q."closedAt" AS achieved, (
        SELECT count(*) FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(q.state->'answers') = 'array'
            THEN q.state->'answers' ELSE '[]'::jsonb END
        ) WITH ORDINALITY AS a(answer, position)
        WHERE a.answer = q.state->'questions'->(a.position::int - 1)->'correct'
      )::numeric AS score
      FROM ${quizRuns} q CROSS JOIN bounds b
      WHERE q."closedAt" >= b.starts AND q."closedAt" < b.resets AT TIME ZONE 'UTC'

      UNION ALL
      SELECT 'maw', m."ownerId", m."createdAt", m."awardUnits"::numeric / ${practice ? 8 : 100}
      FROM ${mawRounds} m CROSS JOIN bounds b
      WHERE m."createdAt" >= b.starts AND m."createdAt" < b.resets AT TIME ZONE 'UTC'
        AND m."awardUnits" > 0 ${mawFilter}

      UNION ALL
      SELECT 'hunt', h."ownerId", h."closedAt", h."awardUnits"::numeric / NULLIF(h."entryUnits", 0)
      FROM "ArcadeMinefieldRound" h CROSS JOIN bounds b
      WHERE h.practice = ${practice} AND h."closedAt" >= b.starts
        AND h."closedAt" < b.resets AT TIME ZONE 'UTC' AND h."awardUnits" > 0

      UNION ALL
      SELECT 'higher', h."ownerId", h."closedAt", h.correct::numeric
      FROM "ArcadeHigherRound" h CROSS JOIN bounds b
      WHERE h.practice = ${practice} AND h."closedAt" >= b.starts
        AND h."closedAt" < b.resets AT TIME ZONE 'UTC' AND h.correct > 0
    ), best AS (
      SELECT DISTINCT ON (game, "ownerId") game, "ownerId", achieved, score
      FROM results WHERE score > 0
      ORDER BY game, "ownerId", score DESC, achieved
    ), ranked AS (
      SELECT *, rank() OVER (PARTITION BY game ORDER BY score DESC)::int AS rank,
        row_number() OVER (PARTITION BY game ORDER BY score DESC, achieved, "ownerId") AS position
      FROM best
    )`;
}

export async function weeklyArcadeLeaderboards(
  access: ArcadeAccess | null,
  mode: 'practice' | 'real',
  now = new Date(),
) {
  const practice = mode === 'practice';
  const viewer = !access
    ? ''
    : practice
      ? arcadePracticeOwner(access)
      : access.discordId;
  const [result] = await db().$queryRaw<WeeklyLeaderboards[]>`
    ${rankedArcadeWeek(practice, now)}, names AS (
      SELECT c."displayName", c.slug, i."externalId",
        'w' || left(translate(encode(sha256(convert_to(c.id::text, 'UTF8')), 'base64'), '+/', '-_'), 19) AS "practiceId"
      FROM "Collector" c
      LEFT JOIN "ExternalIdentity" i ON i."collectorId" = c.id
        AND i.provider = 'DISCORD' AND i."authenticatedAt" IS NOT NULL
      WHERE c."isPublic" AND c."showCommunityActivity" AND c."showUsername"
        AND c."mergedIntoCollectorId" IS NULL
    )
    SELECT to_char(b.resets AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "resetsAt", COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'game', r.game, 'rank', r.rank, 'score', r.score, 'viewer', r."ownerId" = ${viewer},
        'name', (
          SELECT coalesce(nullif(n."displayName", ''), n.slug)
          FROM names n
          WHERE n."externalId" = r."ownerId" OR (${practice} AND n."practiceId" = r."ownerId")
          LIMIT 1
        )
      ) ORDER BY r.game, r.position)
      FROM ranked r WHERE r.position <= 10 OR r.rank = 1
    ), '[]'::jsonb) AS entries
    FROM bounds b
  `;
  return result;
}

// Only return the signed-in player's own receipts in the selected competition.
export async function personalArcadePrizes(
  access: ArcadeAccess,
  practice: boolean,
) {
  const ownerId = practice ? arcadePracticeOwner(access) : access.discordId;
  if (!ownerId) return [];
  return db().arcadeWeeklyPrize.findMany({
    where: { ownerId, practice },
    orderBy: [{ resetAt: 'desc' }, { game: 'asc' }],
    take: 12,
    select: {
      game: true,
      resetAt: true,
      tied: true,
      real: true,
      units: true,
      paidAt: true,
    },
  });
}
