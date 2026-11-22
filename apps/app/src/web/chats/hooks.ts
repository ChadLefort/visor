import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FileMention } from '@visor/shared/code/file-mentions';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import type { PlanningSource } from '@visor/shared/planning';
import type { AgentSettings } from '@visor/shared/types';
import { call } from '@visor/ui/api';

import { ARCHIVED_KEY } from '@/web/archive/archive';
import { conversation, conversations, keyed } from '@/web/data/conversations';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { invalidatePlanning } from '@/web/planning/queries';
import type { DashboardSearch } from '@/web/router/search';
import { useWorkspaceSearch } from '@/web/router/workspace-state';

export type NewChat = {
  content: string;
  images: ImageAttachment[];
  fileMentions?: FileMention[];
  folder?: string;
  mode: 'folder' | 'worktree';
  agent?: AgentSettings;
  links?: {
    linkedTicket?: { key: string };
    linkedTickets?: { key: string; summary?: string }[];
    pullRequest?: string;
    pullRequests?: string[];
  };
  planningSource?: PlanningSource;
  /** Background Visor reads with the first message, which the page doesn't show. */
  context?: string;
  /** The conversation a side chat is asked from, which Visor reads as its background. */
  sideOf?: string;
};

export const useCreateChat = (onCreated: (key: string) => void) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (input: NewChat) => call(conversations.chats.$post({ json: input })),
    onSuccess: async (chat, input) => {
      // A new item opens at once, so the sidebar reads it now rather than at the next tick.
      void refreshDashboard(client);

      if (input.planningSource) {
        await invalidatePlanning(client);
        void client.invalidateQueries({ queryKey: ['calendar'] });
      }

      onCreated(chat.key);
    },
  });
};

export const useRenameChat = (key: string) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (title: string) =>
      call(conversation.title.$post({ ...keyed(key), json: { title } })),
    onSuccess: () => {
      void refreshDashboard(client, { conversation: key, streamed: true });
      // An archived chat's row is in the archived list, which the dashboard's stream doesn't bring.
      void client.invalidateQueries({ queryKey: ARCHIVED_KEY });
    },
  });
};

export const useStartNewChat = () => {
  const navigate = useNavigate();

  return (project?: string, link?: string, prompt?: string) => {
    void navigate({
      to: project ? '/projects' : '/chat',
      search: (previous: DashboardSearch) => ({ ...previous, project, link, prompt }),
    });
  };
};

export const useChatProject = () => useWorkspaceSearch().project;

export const useEditProject = () => {
  const navigate = useNavigate();

  return (path: string) => {
    void navigate({ to: '/projects/edit', search: { project: path } });
  };
};

export const useProjectActions = () => {
  const client = useQueryClient();

  const mutation = useMutation({
    retry: false,
    mutationFn: (
      change: { action: 'add'; paths: string[] } | { action: 'remove'; path: string },
    ) =>
      change.action === 'add'
        ? call(conversations.projects.$post({ json: { paths: change.paths } }))
        : call(conversations.projects.remove.$post({ json: { path: change.path } })),
    onSettled: () => {
      void refreshDashboard(client, { streamed: true });
    },
  });

  return {
    ...mutation,
    // Calls back once they're projects, so a failure stays where it can be retried.
    add: (paths: string[], onAdded: () => void) =>
      mutation.mutate({ action: 'add', paths }, { onSuccess: onAdded }),
  };
};
