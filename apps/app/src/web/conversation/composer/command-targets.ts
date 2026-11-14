import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { conversationFolder } from '@visor/shared/code/file-mentions';
import type { AgentStatus, ConversationSnapshot } from '@visor/shared/conversation';
import type { ModelOption, Ticket } from '@visor/shared/types';
import { copyText } from '@visor/ui/useCopy';

import { jiraKeyOf, pullOf } from '@/web/ci/link-targets';
import { ticketLinksOptions } from '@/web/ci/queries';
import { useOpenCode } from '@/web/code/hooks';
import { openCommandPalette } from '@/web/commands/CommandPalette';
import { snapshotKey } from '@/web/data/query-keys';
import { useAgentPicks, useModelCatalog } from '@/web/runs/model/queries';

// Visor's newest reply in what's loaded, which is the end of the conversation.
const lastReply = (snapshot: ConversationSnapshot | undefined) =>
  snapshot?.messages.findLast((message) => message.role === 'assistant' && message.text.trim())
    ?.text;

// A Jira or GitHub link opens the app's page for it, and anything else opens in the browser.
const useLinkOpeners = (ticket: Ticket) => {
  const navigate = useNavigate();
  const links = useQuery(ticketLinksOptions(ticket)).data;
  const jira = links?.jira?.state === 'available' ? links.jira.url : undefined;
  const github = links?.github?.state === 'available' ? links.github.url : undefined;

  const openJira = (url: string) => {
    const key = jiraKeyOf(url);

    if (key) void navigate({ to: '/jira/$key', params: { key } });
    else window.open(url, '_blank', 'noopener');
  };

  const openPull = (url: string) => {
    const target = pullOf(url);

    if (target) void navigate({ to: '/github/$owner/$repo/pull/$number', params: target });
    else window.open(url, '_blank', 'noopener');
  };

  return {
    openJira: jira ? () => openJira(jira) : undefined,
    openPullRequest: github ? () => openPull(github) : undefined,
  };
};

/** What the composer's model and "open" commands act on. */
export const useCommandTargets = (ticket: Ticket, agent: AgentStatus) => {
  const client = useQueryClient();
  const picks = useAgentPicks(ticket.key);
  const models: ModelOption[] = useModelCatalog(ticket.key).data?.models ?? [];
  const openCode = useOpenCode();
  const folder = conversationFolder(ticket);
  const links = useLinkOpeners(ticket);

  return {
    models,
    setModel: (model: ModelOption) => picks.model(agent, model),
    toggleFast: agent.model.fast ? () => picks.fast(agent, !agent.fast) : undefined,
    copyReply: () => {
      const text = lastReply(client.getQueryData(snapshotKey(ticket.key)));

      if (text) void copyText(text);
    },
    openCode: folder ? () => openCode(folder) : undefined,
    ...links,
    resume: openCommandPalette,
  };
};
