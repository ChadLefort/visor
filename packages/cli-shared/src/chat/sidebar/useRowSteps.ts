import { useApp } from '@visor/cli-shared/app/context';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import type { Ticket } from '@visor/shared/chats/ticket';
import { stepPlacement } from '@visor/shared/order/order';
import { rowChange, withRowChange } from '@visor/shared/sections/row-change';
import { sectionOf } from '@visor/shared/sections/sections';

import { saveRowChange } from '../backend/actions';
import { useDashboardCache } from '../backend/live';
import { chatOf } from './chat-groups';
import type { ChatGroup } from './chat-groups';

const orderedRows = (groups: readonly ChatGroup[]) =>
  groups.flatMap(({ id, rows }) => {
    if (id === 'needs-you' || id === 'snoozed') return [];

    const chats = rows.flatMap((row) => chatOf(row) ?? []);
    const sectionIn = (chat: Ticket) => (id === 'pinned' ? id : sectionOf(chat));

    return [...new Set(chats.map(sectionIn))].map((section) =>
      chats.flatMap((chat) => (sectionIn(chat) === section ? [chat.key] : [])),
    );
  });

export const useRowSteps = (groups: readonly ChatGroup[]) => {
  const { chats } = useApp();
  const run = useRun();
  const { read, update } = useDashboardCache();
  const ordered = orderedRows(groups);

  return (key: string, step: -1 | 1) => {
    const placement = stepPlacement(ordered, key, step);

    return (
      placement &&
      (() => {
        const before = read();
        const change = rowChange(before?.pins ?? [], key, placement);

        update((dashboard) => withRowChange(dashboard, change));

        run(
          () => saveRowChange(chats, change),
          () =>
            update((dashboard) => ({
              ...dashboard,
              pins: before?.pins,
              sections: before?.sections,
            })),
        );
      })
    );
  };
};
