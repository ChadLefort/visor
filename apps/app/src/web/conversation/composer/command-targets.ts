import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { AgentStatus, ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationDirectory } from '@visor/shared/code/file-mentions';
import { parsePullPrefix } from '@visor/shared/github/github';
import { jiraKeyOf } from '@visor/shared/jira/jira-panel';
import type { ModelOption } from '@visor/shared/models/model-options';
import { SHELL_COMMANDS } from '@visor/shared/navigation/web-shell';
import { runCommand } from '@visor/ui/commands/registry';
import { copyText } from '@visor/ui/controls/useCopy';

import { ticketLinksOptions } from '~/web/ci/queries';
import { useOpenCode } from '~/web/code/hooks';
import { snapshotKey } from '~/web/data/query-keys';
import { useAgentPicks, useModelCatalog } from '~/web/runs/model/queries';

const lastReply = (snapshot: ConversationSnapshot | undefined) =>
  snapshot?.messages.findLast((message) => message.role === 'assistant' && message.text.trim())
    ?.text;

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
    const target = parsePullPrefix(url);

    if (target) void navigate({ to: '/github/$owner/$repo/pull/$number', params: target });
    else window.open(url, '_blank', 'noopener');
  };

  return {
    openJira: jira ? () => openJira(jira) : undefined,
    openPullRequest: github ? () => openPull(github) : undefined,
  };
};

export const useCommandTargets = (ticket: Ticket, agent: AgentStatus) => {
  const client = useQueryClient();
  const picks = useAgentPicks(ticket.key);
  const models: ModelOption[] = useModelCatalog(ticket.key).data?.models ?? [];
  const openCode = useOpenCode();
  const directory = conversationDirectory(ticket);
  const links = useLinkOpeners(ticket);

  return {
    models,
    setModel: (model: ModelOption) => picks.model(agent, model),
    toggleFast: agent.model.fast ? () => picks.fast(agent, !agent.fast) : undefined,
    copyReply: () => {
      const text = lastReply(client.getQueryData(snapshotKey(ticket.key)));

      if (text) void copyText(text);
    },
    openCode: directory ? () => openCode(directory) : undefined,
    ...links,
    resume: () => {
      runCommand(SHELL_COMMANDS.palette.id);
    },
  };
};
