import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { needHref } from '@visor/shared/needs-you/needs-you';
import { eventSearch } from '@visor/shared/todos/event-search';
import { LinkedPlanningSchema } from '@visor/shared/todos/planning';

import { useRead } from '../backend/useRead';
import type { PanelRow } from '../details/PanelList';
import { useBrowse } from '../links/useBrowse';
import { Entry } from './fact-rows';
import { shortTime } from './short-time';

export const usePlanningRows = (chat: string): PanelRow[] => {
  const hex = useHex();
  const browse = useBrowse();

  const linked = useRead({
    name: 'planning',
    path: `/api/planning/${encodeURIComponent(chat)}`,
    schema: LinkedPlanningSchema,
    wanted: true,
  });

  const todoWhen = (dueAt?: string) => (dueAt ? shortTime(dueAt) : 'No due date');

  return [
    ...(linked?.todos ?? []).map(({ id, title, completed, dueAt }) => ({
      id: `todo-${id}`,
      start: (
        <Entry
          mark={
            <span fg={completed ? hex.success : hex.muted}>
              {completed ? icons.checkmark : icons.circle}
            </span>
          }
          title={title}
          notes={[completed ? 'Done' : todoWhen(dueAt)]}
        />
      ),
      run: () => browse(needHref({ kind: 'todo', id })),
    })),
    ...(linked?.events ?? []).map((event) => ({
      id: `event-${event.id}`,
      start: (
        <Entry
          mark={<span fg={hex.muted}>{icons.calendar}</span>}
          title={event.title}
          notes={[event.allDay ? `${event.start} · All day` : shortTime(event.start)]}
        />
      ),
      run: () =>
        browse(
          needHref({ kind: 'event', source: 'pi', id: event.id, day: eventSearch(event).date }),
        ),
    })),
  ];
};
