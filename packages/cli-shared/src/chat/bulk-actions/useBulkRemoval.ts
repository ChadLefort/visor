import { useQueries } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { apiPath } from '@visor/shared/api/api-paths';
import {
  bulkRemoval,
  chatCount,
  defaultRunsChoice,
  itemsWithRuns,
} from '@visor/shared/chats/bulk-actions';
import type { Picked, RunsChoice } from '@visor/shared/chats/bulk-actions';
import { RemovableRunsSchema } from '@visor/shared/chats/chats';
import { settleEach } from '@visor/shared/chats/settle-each';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { useState } from 'react';

import { conversationActions, deleteLocalTask } from '../backend/actions';
import { useDashboardPart } from '../backend/live';
import { answerQuery } from '../backend/useRead';
import { useChat, useChatStore } from '../screen/store';
import type { ChatStore } from '../screen/store';

const followOverlay = (store: ChatStore) => {
  let isOpen = store.getState().overlay === 'bulk-remove';

  const unfollow = store.subscribe(({ overlay }) => {
    if (overlay !== 'bulk-remove') isOpen = false;
  });

  return () => {
    unfollow();

    return isOpen;
  };
};

const useRunsChoices = (items: readonly Picked[]) => {
  const { chats } = useApp();
  const conversations = useDashboardPart((dashboard) => conversationsOf(dashboard)) ?? [];

  const splits = itemsWithRuns(items, conversations);

  const answers = useQueries({
    queries: splits.map(({ ticket }) => ({
      ...answerQuery(chats, {
        path: apiPath('removeChat', { key: ticket.key }),
        schema: RemovableRunsSchema,
      }),
      gcTime: 0,
    })),
  });

  return {
    choices: new Map(
      splits.flatMap(({ ticket }, index): [string, RunsChoice][] => {
        const data = answers[index]?.data;

        return data ? [[ticket.key, defaultRunsChoice(data)]] : [];
      }),
    ),
    ready: answers.every(({ data }) => data),
    error: answers.find(({ error }) => error)?.error?.message,
  };
};

const useRemoveOne = (choices: ReadonlyMap<string, RunsChoice>) => {
  const { chats } = useApp();
  const { toast } = useToast();

  return async ({ ticket, task }: Picked) => {
    if (task) {
      await deleteLocalTask(chats, task.id, task.revision);

      return;
    }

    const { stayed } = await conversationActions(chats, ticket.key).remove(choices.get(ticket.key));

    if (stayed.length) toast(stayed.join(' '), 'info');
  };
};

export const useBulkRemoval = (picked: readonly Picked[]) => {
  const { toast } = useToast();
  const store = useChatStore();
  const [opened] = useState(picked);
  const [removing, setRemoving] = useState(false);
  const [failed, setFailed] = useState<string>();
  const left = useChat((state) => state.picked);
  const items = opened.filter(({ ticket }) => left.includes(ticket.key));
  const { choices, ready, error } = useRunsChoices(items);
  const removeOne = useRemoveOne(choices);

  const removeAll = async () => {
    setRemoving(true);

    const isStillOpen = followOverlay(store);

    const { done, failure } = await settleEach(
      items,
      removeOne,
      ({ ticket }) => ticket.summary,
      "couldn't be removed",
    );

    const { chatsGone, open } = store.getState();
    const isHere = isStillOpen();

    chatsGone(done.map(({ ticket }) => ticket.key));
    setRemoving(false);
    setFailed(failure?.message);

    if (!failure) toast(`Removed ${chatCount(done.length)}.`);
    else if (!isHere) toast(failure.message, 'error');

    if (isHere && !failure) open();
  };

  const { verb, title, notes } = bulkRemoval(
    items,
    items.flatMap(({ ticket }) => choices.get(ticket.key) ?? []),
  );

  return {
    title,
    label: verb,
    note: [
      ...notes,
      failed,
      error,
      ready || error ? undefined : 'Reading their runs...',
      removing && (verb === 'Delete' ? 'Deleting...' : 'Removing...'),
    ]
      .filter(Boolean)
      .join('\n'),
    removing,
    remove: ready && !removing ? () => void removeAll() : undefined,
  };
};
