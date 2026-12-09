import type { CalendarColor } from './calendar-sources';

type Planned = { id: string; title: string; day: string; at: string };

export type PlannedItem =
  | (Planned & { kind: 'todo'; todo: string })
  | (Planned & { kind: 'snoozed'; chat: string })
  | (Planned & { kind: 'run'; cron: string; runs?: { times: string[]; label: string } });

export const PLANNED_KINDS = {
  todo: { label: 'Due todo', color: 'yellow' },
  snoozed: { label: 'Wakes', color: 'purple' },
  run: { label: 'Agent run', color: 'teal' },
} as const satisfies Record<PlannedItem['kind'], { label: string; color: CalendarColor }>;
