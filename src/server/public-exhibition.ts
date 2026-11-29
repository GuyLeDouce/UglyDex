import 'server-only';
import { cache } from 'react';
import { dexView } from './dex';
import { progressionView } from './progression';

// Share the same public projections between server-rendered sections and metadata
// within a single request. Changes to visibility take effect on the next request.
export const publicGuide = cache((id: string) => dexView(id, true));
export const publicProgress = cache((id: string) =>
  progressionView('COLLECTOR', id, true),
);
