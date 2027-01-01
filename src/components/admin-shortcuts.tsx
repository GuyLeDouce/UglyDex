import 'server-only';
import { AdminMenu } from './admin-menu';

export function AdminShortcuts({
  actor,
  city,
  market,
  inventory,
}: {
  actor: string | null;
  city: boolean;
  market: boolean;
  inventory: boolean;
}) {
  if (!actor) return null;
  const owner = actor.startsWith('collector:');
  const groups: Record<string, string[][]> = {
    'Quick access': [
      ['/admin', 'Collector support'],
      ['/admin/recognition', 'Recognition cards'],
      ...(owner ? [['/admin/agent', 'Ugly Agent']] : []),
      ['/admin/portal', 'Portal Exchange'],
      ['/admin/city-v2', 'Ugly City V2 preview'],
    ],
    'Malformed Marketplace': [
      ...(owner && inventory
        ? [['/admin/marketplace/inventory', 'Wallet inventory']]
        : []),
      ...(owner && market ? [['/admin/marketplace', 'Buyer preview']] : []),
      ...(owner && process.env.ADMIN_TRAIT_MODEL_B
        ? [['/admin/marketplace/values', 'Trait values · $CHARM']]
        : []),
    ],
    'Private previews': [
      ['/admin/machine', 'Malformed Machine'],
      ['/admin/headquarters', 'Headquarters'],
      ['/admin/headquarters?view=first', 'One Squig · new collector'],
      ...(city ? [['/admin/city/arrival', 'Visitor landing']] : []),
      ['/admin/ugly-city', 'Ugly City playtest'],
      ['/admin/progression', 'Progression lab'],
      ['/admin/city', 'Display settings'],
    ],
    Arcade: [
      ['/admin/arcade', 'Arcade overview'],
      ...(owner ? [['/admin/arcade/economy-test', 'Economy test']] : []),
      ['/admin/arcade/higher', 'Higher or Uglier'],
      ['/admin/arcade/minefield', 'Squig Portal Hunt'],
    ],
    'Collection & rewards': [
      ['/admin/portal/manage', 'Portal settings'],
      ['/admin/collection', 'Collection admin'],
      ['/recognition', 'Recognition wallet login'],
      ['/admin/collectibles', 'Official collectibles'],
      ['/admin/customs', 'Customs'],
      ['/admin/editions', 'Editions'],
      ['/admin/blockwallet', 'Blocked wallets'],
    ],
    'Operations & diagnostics': [
      ['/admin/production', 'Production status'],
      ['/admin/integrations', 'Integration health'],
      ['/admin/collectors', 'Collector diagnostics'],
      ['/admin/collections', 'Collection diagnostics'],
      ['/admin/activity', 'Activity inspection'],
      ['/admin/provenance', 'Provenance'],
      ['/admin/reconciliation', 'Reconciliation'],
      ['/admin/sharing', 'Sharing diagnostics'],
    ],
  };
  return <AdminMenu groups={groups} city={city} />;
}
