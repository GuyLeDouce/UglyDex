import { readFile } from 'node:fs/promises';
import { notFound } from 'next/navigation';
import { adminActor } from '@/server/admin';
import Machine from './machine';
import { pool } from './demo';

export const dynamic = 'force-dynamic';

export default async function Preview() {
  if (!(await adminActor())) notFound();
  const images = await Promise.all(
    [
      'machine-title',
      'exchange-title',
      ...pool.map(String),
      'crank',
      'pop',
      'rare',
      'legend',
    ].map(async (name) => {
      const audio = ['crank', 'pop', 'rare', 'legend'].includes(name);
      const bytes = await readFile(
        process.cwd() +
          '/assets/private/machine/' +
          name +
          (audio ? '.mp3' : '.webp'),
      );
      return [
        name,
        (audio ? 'data:audio/mpeg;base64,' : 'data:image/webp;base64,') +
          bytes.toString('base64'),
      ] as const;
    }),
  );
  return <Machine art={Object.fromEntries(images)} />;
}
