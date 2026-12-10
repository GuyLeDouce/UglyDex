import Link from 'next/link';
import { quizRounds } from '@/domain/insquigniation-credits';
import { arcadeCanUseRealCredits } from '@/server/arcade-bridge';
import { weeklyArcadeLeaderboards } from '@/server/arcade-leaderboards';
import { requireArcade } from '@/server/arcade-page';

const number = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 3 });
const resetDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Toronto',
  dateStyle: 'long',
});

const games = [
  {
    id: 'quiz',
    name: 'InSquigniation',
    path: 'insquigniation',
    theme: 'broadcast',
    metric: 'Best score',
    suffix: ' / ' + quizRounds,
  },
  {
    id: 'maw',
    name: 'Enter the Maw',
    path: 'enter-the-maw',
    theme: 'maw',
    metric: 'Biggest win',
    suffix: ' credits',
  },
  {
    id: 'hunt',
    name: 'Squig Portal Hunt',
    path: 'squig-portal-hunt',
    theme: 'portal',
    metric: 'Best multiplier',
    suffix: '×',
  },
  {
    id: 'higher',
    name: 'Higher or Uglier',
    path: 'higher-or-uglier',
    theme: 'specimen',
    metric: 'Longest streak',
    suffix: '',
  },
] as const;

export default async function ArcadeLeaderboardsPage({
  searchParams,
}: {
  searchParams: Promise<{ practice?: string }>;
}) {
  const access = await requireArcade();
  const realAvailable = arcadeCanUseRealCredits(access);
  const practice = !realAvailable || (await searchParams).practice === '1';
  const board = await weeklyArcadeLeaderboards(
    access,
    practice ? 'practice' : 'real',
  ).catch(() => null);

  return (
    <div className="arcade-world arcade-station" data-machine="records">
      <section className="arcade-station-sign">
        <div>
          <h1>Weekly leaderboards</h1>
          <p>New standings every Sunday at 8 p.m. Eastern.</p>
          {board && (
            <p>
              Next reset{' '}
              <time dateTime={board.resetsAt.toISOString()}>
                {resetDate.format(board.resetsAt)} at 8 p.m. ET
              </time>
            </p>
          )}
        </div>
      </section>
      <nav className="arcade-controls" aria-label="Leaderboard mode">
        {realAvailable && (
          <Link
            className="button"
            href="/arcade/leaderboards"
            aria-current={!practice ? 'page' : undefined}
          >
            Real Credits
          </Link>
        )}
        <Link
          className="button"
          href="/arcade/leaderboards?practice=1"
          aria-current={practice ? 'page' : undefined}
        >
          Practice
        </Link>
      </nav>
      {board ? (
        <div className="arcade-leaderboard-grid">
          {games.map((game) => {
            const entries = board.entries.filter((row) => row.game === game.id);
            return (
              <section
                className="arcade-records-terminal"
                data-machine={game.theme}
                aria-labelledby={game.id + '-leaderboard'}
                key={game.id}
              >
                <h2 id={game.id + '-leaderboard'}>{game.name}</h2>
                {entries.length ? (
                  <table aria-label={game.name + ' weekly standings'}>
                    <thead>
                      <tr>
                        <th scope="col">Rank</th>
                        <th scope="col">Player</th>
                        <th scope="col">{game.metric}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entries.map((entry, position) => (
                        <tr
                          key={position}
                          data-viewer={entry.viewer || undefined}
                        >
                          <td>{entry.rank}</td>
                          <td>
                            {entry.viewer
                              ? 'You'
                              : (entry.name ?? 'Anonymous player')}
                          </td>
                          <td>
                            {number.format(entry.score)}
                            {game.suffix}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <>
                    <p>{game.metric}</p>
                    <p>No scores this week yet.</p>
                  </>
                )}
                <Link
                  href={
                    '/arcade/' + game.path + (practice ? '?practice=1' : '')
                  }
                >
                  Play {game.name}
                </Link>
              </section>
            );
          })}
        </div>
      ) : (
        <p role="status">Weekly standings are temporarily unavailable.</p>
      )}
    </div>
  );
}
