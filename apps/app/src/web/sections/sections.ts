import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { SectionId } from '@visor/shared/sections/sections';

export const sectionHolding = (dashboard: Dashboard | undefined, key: string) =>
  dashboard?.sections?.find(({ keys }) => keys.includes(key))?.id;

export const sectionItems = (
  dashboard: Dashboard,
  id: SectionId,
  excluded: ReadonlySet<string> = new Set(),
) => {
  const byKey = new Map(conversationsOf(dashboard).map((item) => [item.key, item]));
  const keys = dashboard.sections?.find((section) => section.id === id)?.keys ?? [];

  return keys.flatMap((key) => (excluded.has(key) ? [] : (byKey.get(key) ?? [])));
};
