import type { VisibleAchievementBadge } from './achievement-badges';

export function achievementCardArt(badge: VisibleAchievementBadge) {
  if (badge.url.startsWith('/api/achievement-badges/')) {
    const url = new URL(badge.url, 'https://uglydex.com');
    url.searchParams.set('art', 'card');
    return url.pathname + url.search;
  }
  return `/achievement-art/${encodeURIComponent(badge.key)}.webp`;
}
