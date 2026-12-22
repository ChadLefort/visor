import { skipToken, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { icons } from '@visor/cli-shared/theme/icons';
import { removeTakesRuns } from '@visor/shared/chats/archive';
import { RemovableRunsSchema } from '@visor/shared/chats/chats';
import {
  deleteTaskNote,
  removeNote,
  removeTitle,
  TASK_CHANGED,
  taskForRemoval,
} from '@visor/shared/chats/removal';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { useState } from 'react';

import { conversationActions, conversationPath, deleteLocalTask } from '../backend/actions';
import { useDashboardPart } from '../backend/live';
import { useRun } from '../conversation/useRun';
import { useChatStore } from '../screen/store';

const useRunsToRemove = (ticket: Ticket) => {
  const { chats } = useApp();
  const [chosen, setChosen] = useState<boolean>();

  const taken = useDashboardPart((dashboard) =>
    removeTakesRuns(ticket, conversationsOf(dashboard)),
  );

  const { data, error } = useQuery({
    queryKey: ['chat', 'removable-runs', ticket.key],
    queryFn: taken
      ? ({ signal }) =>
          chats.get(`${conversationPath(ticket.key)}/remove`, RemovableRunsSchema, signal)
      : skipToken,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  if (!taken) return { ready: true, notes: [] };

  if (!data) return { ready: false, notes: [error?.message ?? 'Reading its runs...'] };

  const { choice } = data;
  const runs = chosen ?? choice?.ticked ?? false;

  return {
    ready: true,
    notes: choice ? [choice.description, ...(runs ? [] : [choice.off])] : [],
    choice: choice && {
      label: choice.label,
      mark: runs ? icons.checkmark : icons.circle,
      run: () => setChosen(!runs),
    },
    body: { runs, seen: data.runs.map(({ key }) => key) },
  };
};

export const useRemoval = (ticket: Ticket) => {
  const { chats } = useApp();
  const { toast } = useToast();
  const store = useChatStore();
  const run = useRun();
  const task = useDashboardPart(({ localTasks }) => taskForRemoval(ticket, localTasks));
  const [opened] = useState(task);
  const { ready, notes, choice, body } = useRunsToRemove(ticket);

  const removing = (action: () => Promise<string[]>) => () => {
    store.getState().open();

    run(async () => {
      const stayed = await action();
      const { key, newChat } = store.getState();

      if (key === ticket.key) newChat();

      if (stayed.length) toast(stayed.join(' '), 'info');
      else toast('Removed.');
    });
  };

  if (opened) {
    const changed = task?.revision !== opened.revision;

    return {
      title: 'Delete local task?',
      note: [deleteTaskNote(opened), ...(changed ? [TASK_CHANGED] : [])].join('\n'),
      label: 'Delete local task',
      remove: changed
        ? undefined
        : removing(async () => {
            await deleteLocalTask(chats, opened.id, opened.revision);

            return [];
          }),
    };
  }

  return {
    title: `Remove ${removeTitle(ticket)}?`,
    note: [removeNote(ticket), ...notes].join('\n'),
    label: 'Remove',
    choice,
    remove: ready
      ? removing(async () => (await conversationActions(chats, ticket.key).remove(body)).stayed)
      : undefined,
  };
};
