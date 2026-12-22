import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { displayTime } from '@visor/shared/time/display-time';
import { eventSearch } from '@visor/shared/todos/event-search';

import type { PanelRow } from '../details/PanelList';
import { useOpenTarget } from '../links/useOpenTarget';
import { eventTime } from '../planning/event-time';
import { usePlanning } from '../planning/usePlanning';
import { Entry } from './fact-rows';

export const usePlanningRows = (chat: string): PanelRow[] => {
  const hex = useHex();
  const openTarget = useOpenTarget();

  const linked = usePlanning(chat);

  const todoWhen = (dueAt?: string) => (dueAt ? displayTime(dueAt) : 'No due date');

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
      run: () => openTarget({ kind: 'todo', id }),
    })),
    ...(linked?.events ?? []).map((event) => ({
      id: `event-${event.id}`,
      start: (
        <Entry
          mark={<span fg={hex.muted}>{icons.calendar}</span>}
          title={event.title}
          notes={[eventTime(event)]}
        />
      ),
      run: () =>
        openTarget({ kind: 'event', source: 'pi', id: event.id, day: eventSearch(event).date }),
    })),
  ];
};
