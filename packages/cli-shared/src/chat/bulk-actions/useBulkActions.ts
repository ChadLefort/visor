import { useRenderer } from '@opentui/react';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { copyText } from '@visor/cli-shared/hooks/useSelectionClipboard';
import type { Command } from '@visor/cli-shared/navigation/moves';
import { icons } from '@visor/cli-shared/theme/icons';
import { apiPath } from '@visor/shared/api/api-paths';
import { bulkOffers, chatCount } from '@visor/shared/chats/bulk-actions';
import type { Picked } from '@visor/shared/chats/bulk-actions';
import { settleEach } from '@visor/shared/chats/settle-each';
import { ticketExternalLinksSchema } from '@visor/shared/ci/view';

import { conversationActions, setArchived, setPinned, snoozeChat } from '../backend/actions';
import type { ChatBackend } from '../backend/client';
import { useChatStore } from '../screen/store';

type BulkAction = Command & { id: string };

const finishAll = async (chats: ChatBackend, items: readonly Picked[]) => {
  const { failure } = await settleEach(
    items,
    ({ ticket }) => conversationActions(chats, ticket.key).finish(),
    ({ ticket }) => ticket.summary,
    "couldn't be marked done",
  );

  if (failure) throw failure;
};

const jiraLinks = async (chats: ChatBackend, items: readonly Picked[]) => {
  const links = await Promise.all(
    items.map(({ ticket: { key } }) =>
      chats.get(apiPath('chatLinks', { key }), ticketExternalLinksSchema(key)),
    ),
  );

  return links.flatMap(({ jira }) => (jira.state === 'available' ? [jira.url] : [])).join('\n');
};

type Task = { done: string; failed: string; run: () => Promise<unknown> };

const useBulkRun = () => {
  const { toast } = useToast();
  const store = useChatStore();

  return ({ done, failed, run }: Task) =>
    () => {
      store.getState().open();

      run().then(
        () => toast(done),
        (error: unknown) => toast(`${failed}. ${errorMessage(error)}`, 'error'),
      );
    };
};

type Offers = ReturnType<typeof bulkOffers>;

const useBulkTasks = (items: readonly Picked[], { pin, archive }: Offers) => {
  const { chats } = useApp();
  const renderer = useRenderer();
  const start = useBulkRun();
  const count = chatCount(items.length);
  const each = (act: (item: Picked) => Promise<unknown>) => () => Promise.all(items.map(act));

  return {
    pin: start({
      done: `${pin.to ? 'Pinned' : 'Unpinned'} ${count}.`,
      failed: `Couldn't ${pin.to ? 'pin' : 'unpin'} ${count}`,
      run: each(async ({ ticket, pinned }) => {
        if (pinned !== pin.to) await setPinned(chats, ticket.key, pin.to);
      }),
    }),
    wake: start({
      done: `${count} back in the list.`,
      failed: `Couldn't wake ${count}`,
      run: each(({ ticket }) => snoozeChat(chats, ticket.key)),
    }),
    finish: start({
      done: `Marked ${count} done.`,
      failed: "Couldn't mark them done",
      run: () => finishAll(chats, items),
    }),
    archive: start({
      done: `${archive.to ? 'Archived' : 'Unarchived'} ${count}.`,
      failed: `Couldn't ${archive.to ? 'archive' : 'unarchive'} ${count}`,
      run: each(({ ticket: { key } }) => setArchived(chats, { key, archived: archive.to })),
    }),
    copyKeys: start({
      done: 'Copied the ticket keys.',
      failed: "Couldn't copy the ticket keys",
      run: async () => copyText(renderer, items.map(({ ticket }) => ticket.key).join('\n')),
    }),
    copyLinks: start({
      done: 'Copied the Jira links.',
      failed: "Couldn't read the Jira links",
      run: async () => copyText(renderer, await jiraLinks(chats, items)),
    }),
  };
};

const copyActions = (
  { copyKeys, copyLinks }: ReturnType<typeof bulkOffers>,
  tasks: ReturnType<typeof useBulkTasks>,
) => [
  copyKeys &&
    ({
      ...copyKeys,
      id: 'copy-keys',
      key: 'y',
      icon: icons.jira,
      color: 'blue',
      run: tasks.copyKeys,
    } as const),
  copyLinks &&
    ({
      ...copyLinks,
      id: 'copy-links',
      key: 'l',
      icon: icons.jira,
      color: 'blue',
      run: tasks.copyLinks,
    } as const),
];

export const useBulkActions = (items: readonly Picked[]): BulkAction[] => {
  const store = useChatStore();
  const offers = bulkOffers(items);
  const { pin, snooze, finish, archive, remove } = offers;
  const tasks = useBulkTasks(items, offers);

  return [
    { ...pin, id: 'pin', key: 'p', icon: icons.pin, color: 'orange', run: tasks.pin } as const,
    {
      ...snooze,
      id: 'snooze',
      key: 's',
      icon: icons.snooze,
      color: 'info',
      run: snooze.to ? () => store.getState().open('bulk-snooze') : tasks.wake,
    } as const,
    finish &&
      ({
        ...finish,
        id: 'finish',
        key: 'd',
        icon: icons.checkmark,
        color: 'success',
        run: tasks.finish,
      } as const),
    {
      ...archive,
      id: 'archive',
      key: 'a',
      icon: icons.archive,
      color: 'muted',
      run: tasks.archive,
    } as const,
    ...copyActions(offers, tasks),
    {
      ...remove,
      id: 'remove',
      key: 'x',
      icon: icons.trash,
      color: 'error',
      run: () => store.getState().open('bulk-remove'),
    } as const,
  ].filter((action) => action !== undefined);
};
