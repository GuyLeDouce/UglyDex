import { readFile } from 'node:fs/promises';
import { notFound } from 'next/navigation';
import { adminActor } from '@/server/admin';
import Machine from './machine';
import { pool } from './demo';

export const dynamic = 'force-dynamic';

export default async function Preview() {
  if (!(await adminActor())) notFound();
  const images = await Promise.all(
    ['cabinet', ...pool.map(String)].map(async (name) => {
      const bytes = await readFile(
        process.cwd() + '/assets/private/machine/' + name + '.webp',
      );
      return [
        name,
        'data:image/webp;base64,' + bytes.toString('base64'),
      ] as const;
    }),
  );
  return <Machine art={Object.fromEntries(images)} />;
}
