import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FileMention } from '@visor/shared/code/file-mentions';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import type { AgentSettings } from '@visor/shared/models/model-options';
import type { PlanningSource } from '@visor/shared/todos/planning';
import { call } from '@visor/ui/api';

import { ARCHIVED_KEY } from '~/web/archive/archive';
import { CALENDAR_KEY } from '~/web/calendar/hooks';
import { conversation, conversations, keyed } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { invalidatePlanning } from '~/web/planning/queries';
import type { DashboardSearch } from '~/web/router/search';
import { useWorkspaceSearch } from '~/web/router/workspace-state';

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
    guidedReview?: string;
  };
  planningSource?: PlanningSource;
  context?: string;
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
        void client.invalidateQueries({ queryKey: CALENDAR_KEY });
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

const projectChatCountKey = (path: string) => ['projects', 'chats', path] as const;

export const useProjectChatCount = (path: string) =>
  useQuery({
    queryKey: projectChatCountKey(path),
    queryFn: ({ signal }) =>
      call(conversations.projects.chats.$get({ query: { path } }, { init: { signal } })),
    // oxlint-disable-next-line visor/comments -- gcTime 0 forces a fresh server count each open
    // Read afresh each time the dialog opens, never a count from an earlier removal.
    gcTime: 0,
    select: (answer) => answer.chats,
  });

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
    add: (paths: string[], onAdded: () => void) =>
      mutation.mutate({ action: 'add', paths }, { onSuccess: onAdded }),
  };
};
