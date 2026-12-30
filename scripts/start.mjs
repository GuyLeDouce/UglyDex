import 'dotenv/config';
import { spawn } from 'node:child_process';
if (!process.env.DATABASE_URL) {
  console.error(
    'UglyDex startup failed: DATABASE_URL is required (UglyDex-owned PostgreSQL).',
  );
  process.exit(1);
}
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('Invalid PORT');
const child = spawn(
  process.execPath,
  [
    'node_modules/next/dist/bin/next',
    'start',
    '-H',
    '0.0.0.0',
    '-p',
    String(port),
  ],
  { stdio: 'inherit', env: process.env },
);
// Opt-in background import; serving and readiness do not wait for 4,444 images.
const artwork =
  process.env.ARTWORK_WARM_ON_START === 'true'
    ? spawn(
        process.execPath,
        [
          'node_modules/tsx/dist/cli.mjs',
          '--conditions=react-server',
          'scripts/warm-artwork.ts',
        ],
        { stdio: 'inherit', env: process.env },
      )
    : null;
artwork?.on('error', () => console.error('Artwork importer could not start.'));
// Rebuild derived Squig history/achievements, then Field Guides; no upstream imports or migrations.
const collectionsEnabled =
  process.env.COLLECTIONS_RECALCULATE_ON_START === 'true' ||
  (process.env.APP_ENV === 'staging' &&
    process.env.COLLECTIONS_RECALCULATE_ON_START !== 'false');
const collections = collectionsEnabled
  ? spawn(
      process.execPath,
      [
        'node_modules/tsx/dist/cli.mjs',
        '--conditions=react-server',
        'scripts/collection-startup.ts',
      ],
      { stdio: 'inherit', env: process.env },
    )
  : null;
collections?.on('error', () =>
  console.error('Field Guide recalculation could not start.'),
);
collections?.on('exit', (code) => {
  if (code)
    console.error(
      'History recalculation paused; inspect provenance and collection diagnostics.',
    );
});
const arcadeReserve = process.env.ARCADE_HOLDER_RESERVE_CHARM
  ? spawn(
      process.execPath,
      [
        '--import',
        'tsx',
        '--conditions=react-server',
        'scripts/arcade-holder-reserve.ts',
      ],
      { stdio: 'inherit', env: process.env },
    )
  : null;
arcadeReserve?.on('error', () =>
  console.error('Arcade holder reserve check could not start.'),
);
// The web deployment has the Arcade treasury configuration. Supervise the
// timer here so it runs even when nobody has a leaderboard open.
let prizes;
let stopping = false;
function startPrizes() {
  if (
    stopping ||
    process.env.APP_ENV !== 'production' ||
    process.env.ARCADE_WEEKLY_PRIZES_DISABLED === '1'
  )
    return;
  prizes = spawn(
    process.execPath,
    [
      '--import',
      'tsx',
      '--conditions=react-server',
      'scripts/arcade-prizes.ts',
    ],
    { stdio: 'inherit', env: process.env },
  );
  prizes.on('error', () =>
    console.error('Arcade prize worker could not start.'),
  );
  prizes.once('close', () => {
    if (!stopping) setTimeout(startPrizes, 30000).unref();
  });
}
startPrizes();
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    stopping = true;
    prizes?.kill(signal);
    artwork?.kill(signal);
    arcadeReserve?.kill(signal);
    collections?.kill(signal);
    child.kill(signal);
  });
child.on('exit', (code) => {
  stopping = true;
  prizes?.kill('SIGTERM');
  artwork?.kill('SIGTERM');
  arcadeReserve?.kill('SIGTERM');
  collections?.kill('SIGTERM');
  process.exit(code ?? 1);
});

if (
  process.env.RAILWAY_SERVICE_ID === '29c00191-5f48-422c-a349-9ad38cb96127' &&
  process.env.RAILWAY_ENVIRONMENT_ID === 'bcdfc79e-f8e2-4745-99b5-b3c67e4b75d9'
) {
  spawn(
    process.execPath,
    [
      '--import',
      'tsx',
      '--conditions=react-server',
      'scripts/reprice-model-c.ts',
    ],
    { stdio: 'inherit' },
  ).on('error', () => console.error('ModelCJob spawn failed'));
}
