import type { Dashboard } from '@visor/shared/home/dashboard';

export const sectionHolding = (dashboard: Dashboard | undefined, key: string) =>
  dashboard?.sections?.find(({ keys }) => keys.includes(key))?.id;
