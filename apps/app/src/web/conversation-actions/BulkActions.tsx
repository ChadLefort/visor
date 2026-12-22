import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { chatCount, pickedItems } from '@visor/shared/chats/bulk-actions';
import type { Picked } from '@visor/shared/chats/bulk-actions';
import { settleEach } from '@visor/shared/chats/settle-each';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { call } from '@visor/ui/api';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { copyText } from '@visor/ui/controls/useCopy';
import { toast } from '@visor/ui/toasts/toast';
import { lazy, Suspense, useState } from 'react';
import type { FC, ReactNode } from 'react';

import { cachedConversation, useArchiveConversations } from '~/web/archive/archive';
import { ticketLinksOptions } from '~/web/ci/queries';
import { BulkMenu } from '~/web/conversation-list/bulk';
import type { BulkRequest } from '~/web/conversation-list/bulk';
import { conversation, keyed } from '~/web/data/conversations';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { useSnoozeConversations } from '~/web/notifications/snooze';
import { SnoozeDialog } from '~/web/notifications/SnoozeDialog';
import { useSetPins } from '~/web/pins/hooks';
import { mutateWithRetry } from '~/web/shared/mutate-with-retry';

import { bulkMenuSections } from './menu';

const RemoveSelected = lazy(() =>
  import('./RemoveSelected').then((module) => ({ default: module.RemoveSelected })),
);

type BulkDialog = { kind: 'snooze' | 'remove'; items: readonly Picked[]; current: string };

const copy = async (text: string, what: string) => {
  if (!(await copyText(text))) toast.error(`Couldn't copy the ${what}`);
};

const copyTicketLinks = (client: QueryClient, items: readonly Picked[]) =>
  Promise.all(items.map((item) => client.query(ticketLinksOptions(item.ticket)))).then(
    (links) =>
      copy(
        links
          .flatMap((link) => (link.jira.state === 'available' ? [link.jira.url] : []))
          .join('\n'),
        'Jira links',
      ),
    (error: unknown) => toast.error("Couldn't read the Jira links", { error }),
  );

const useMarkDone = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: async (items: readonly Picked[]) => {
      const { failure } = await settleEach(
        items,
        ({ ticket }) => call(conversation.finish.$post(keyed(ticket.key))),
        ({ ticket }) => ticket.summary,
        "couldn't be marked done",
      );

      if (failure) throw failure;
    },
    onError: (error) => toast.error("Couldn't mark them done", { error }),
    onSettled: () => refreshDashboard(client, { streamed: true }),
  });
};

const useBulkMenuOpen = (onDialog: (dialog: BulkDialog) => void) => {
  const client = useQueryClient();
  const openMenu = useContextMenu();
  const setPins = useSetPins();
  const wake = useSnoozeConversations();
  const archive = useArchiveConversations();
  const done = useMarkDone();

  const sections = (items: readonly Picked[], current: string) =>
    bulkMenuSections(items, {
      setPinned: (pinned) =>
        mutateWithRetry(
          setPins.mutate,
          {
            pins: items
              .filter((item) => item.pinned !== pinned)
              .map((item) => ({ kind: 'item' as const, key: item.ticket.key })),
            pinned,
          },
          `Couldn't ${pinned ? 'pin' : 'unpin'} ${chatCount(items.length)}`,
        ),
      snooze: () => onDialog({ kind: 'snooze', items, current }),
      unsnooze: () =>
        mutateWithRetry(
          wake.mutate,
          items.map((item) => ({ key: item.ticket.key, seconds: null })),
          `Couldn't wake ${chatCount(items.length)}`,
        ),
      markDone: () => done.mutate(items),
      setArchived: (archived) =>
        mutateWithRetry(
          archive.mutate,
          items.map((item) => ({ key: item.ticket.key, archived })),
          `Couldn't ${archived ? 'archive' : 'unarchive'} ${chatCount(items.length)}`,
        ),
      copyKeys: () => void copy(items.map((item) => item.ticket.key).join('\n'), 'ticket keys'),
      copyLinks: () => void copyTicketLinks(client, items),
      remove: () => onDialog({ kind: 'remove', items, current }),
      pending: wake.isPending || archive.isPending || done.isPending,
    });

  return ({ event, keys, current }: BulkRequest) => {
    const items = pickedItems(
      client.getQueryData<Dashboard>(DASHBOARD_KEY),
      keys,
      keys.flatMap((key) => cachedConversation(client, key) ?? []),
    );

    if (items.length < 2) return;

    openMenu?.(event, sections(items, current));
  };
};

export const BulkActions: FC<{ children: ReactNode }> = ({ children }) => {
  const [dialog, setDialog] = useState<BulkDialog>();
  const open = useBulkMenuOpen(setDialog);
  const close = () => setDialog(undefined);

  return (
    <BulkMenu value={{ open }}>
      {children}
      <SnoozeDialog
        conversationKeys={
          dialog?.kind === 'snooze' ? dialog.items.map((item) => item.ticket.key) : []
        }
        isOpen={dialog?.kind === 'snooze'}
        onOpenChange={(isOpen) => {
          if (!isOpen) close();
        }}
      />
      {dialog?.kind === 'remove' && (
        <Suspense fallback={null}>
          <RemoveSelected items={dialog.items} current={dialog.current} onClose={close} />
        </Suspense>
      )}
    </BulkMenu>
  );
};
