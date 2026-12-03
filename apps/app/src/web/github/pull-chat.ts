import { useMutation, useQueryClient } from '@tanstack/react-query';
import { GUIDED_REVIEW } from '@visor/shared/github/github';
import type { GithubPull } from '@visor/shared/github/github';
import { toast } from '@visor/ui/toasts/toast';

import { useDashboard } from '~/web/data/dashboard';
import { useLinkedConversations } from '~/web/panels/LinkedItems';
import { openSideChat, startSideChat } from '~/web/side-chats/side-chat';

import { readPullChat } from './queries';

type Pull = Pick<GithubPull, 'repository' | 'number' | 'url'>;

export const usePullChat = (pull: Pull | undefined) => {
  const client = useQueryClient();
  const dashboard = useDashboard().data;

  // Archived ones count too, so a guided review that was archived opens again, not a new one.
  const linked = useLinkedConversations(
    dashboard,
    pull && { kind: 'pull', url: pull.url, repository: pull.repository },
  );

  const latest = linked.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const guide = linked.find(({ summary }) => summary.startsWith(GUIDED_REVIEW));

  const start = useMutation({
    mutationFn: async ({ guided, pull }: { guided: boolean; pull: Pull }) => {
      const chat = await readPullChat(pull.repository, pull.number, guided);

      return startSideChat(client, {
        ...chat,
        images: [],
        mode: 'folder',
        links: { pullRequest: pull.url },
      });
    },
    // No Try again: starting is work, and the button is still there for another go.
    onError: (error, { guided }) =>
      toast.error(guided ? "Couldn't start the guided review" : "Couldn't start a chat", { error }),
  });

  const open = (guided: boolean) => {
    const existing = guided ? guide : latest;

    if (existing) openSideChat(existing.key);
    else if (pull) start.mutate({ guided, pull });
  };

  return {
    chat: () => open(false),
    guide: () => open(true),
    pending: start.isPending,
  };
};

export type PullChat = ReturnType<typeof usePullChat>;
