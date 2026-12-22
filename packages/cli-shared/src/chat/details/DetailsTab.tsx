import { Line } from '@visor/cli-shared/components/Line';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { hasStages, isChat, stageNameOf } from '@visor/shared/chats/ticket';
import type { Ticket, WorkspaceRuntime } from '@visor/shared/chats/ticket';
import { linksOf, ticketPulls } from '@visor/shared/home/dashboard';
import { formatTokens, windowLabel } from '@visor/shared/models/usage-labels';
import { repositoryName } from '@visor/shared/projects/project-groups';
import type { ReactNode } from 'react';

import { usageColor } from '../composer/conversation-parts';
import { PanelList } from './PanelList';
import type { PanelRow } from './PanelList';

const editsIn = (ticket: Ticket) => {
  if (ticket.workspace) return 'In a worktree';

  return ticket.workspaceMode === 'worktree' || hasStages(ticket)
    ? 'In a worktree, once it starts'
    : 'In the folder';
};

const RUNTIMES: Record<WorkspaceRuntime, string> = {
  host: 'This computer',
  container: 'Dev container',
  vm: 'VM',
};

const LABEL_WIDTH = 13;

const started = (date: string) =>
  new Date(date).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

const Fact = ({ label, value, squeeze }: { label: string; value: ReactNode; squeeze: boolean }) => {
  const hex = useHex();

  return (
    <Line flexShrink={squeeze ? 1 : 0}>
      <span fg={hex.muted}>{label.padEnd(LABEL_WIDTH)}</span>
      <span fg={hex.text}>{value}</span>
    </Line>
  );
};

const Aside = ({ children }: { children: string }) => <Line fg={useHex().muted}>{children}</Line>;

const Heading = ({ label }: { label: string }) => (
  <text fg={useHex().blue} paddingTop={1}>
    {label}
  </text>
);

const fact = (label: string, value: ReactNode, end?: string): PanelRow => ({
  id: label,
  start: <Fact label={label} value={value} squeeze={!end} />,
  end: end && <Aside>{end}</Aside>,
});

const heading = (label: string): PanelRow => ({
  id: `heading-${label}`,
  start: <Heading label={label} />,
});

export const DetailsTab = ({ snapshot }: { snapshot: ConversationSnapshot }) => {
  const hex = useHex();
  const { ticket, agent, usage } = snapshot;
  const { context, providerUsage } = agent;

  const tickets = linksOf(ticket).tickets.map(({ id }) => id);
  const pulls = ticketPulls(ticket).map(({ number }) => `#${number}`);

  const rows: PanelRow[] = [
    ...(ticket.repository ? [fact('Project', repositoryName(ticket.repository))] : []),
    fact('Edits', editsIn(ticket)),
    ...(ticket.branch ? [fact('Branch', ticket.branch)] : []),
    ...(isChat(ticket) ? [] : [fact('Stage', stageNameOf(ticket, ticket.stage))]),
    ...(isChat(ticket)
      ? []
      : [fact('Goes on', ticket.mode === 'auto' ? 'By itself' : 'When you say')]),
    ...(tickets.length ? [fact('Ticket', tickets.join(', '))] : []),
    ...(pulls.length ? [fact('Pull request', pulls.join(', '))] : []),
    fact('Runs on', RUNTIMES[ticket.workspaceRuntime ?? 'host']),
    fact('Started', started(ticket.createdAt)),
    ...(ticket.services ?? []).map(({ service, origin }) => fact(service, origin)),
    heading('Context'),
    fact(
      'Used',
      context.tokens === null ? 'Unknown' : formatTokens(context.tokens),
      context.window ? `of ${formatTokens(context.window)}` : undefined,
    ),
    ...(usage.cacheHitPercent === undefined
      ? []
      : [fact('Cache hits', `${Math.round(usage.cacheHitPercent)}%`)]),
    fact('In', formatTokens(usage.input + usage.cacheRead + usage.cacheWrite)),
    fact('Out', formatTokens(usage.output)),
    fact('Cost', usage.costLabel, 'at API prices'),
    ...(providerUsage?.account?.limits.length ? [heading('Limits')] : []),
    ...(providerUsage?.account?.limits ?? []).map((limit) =>
      fact(
        windowLabel(limit.label),
        <span fg={limit.percentage === null ? hex.muted : usageColor(hex, limit.percentage)}>
          {limit.percentage === null ? 'Not reported' : `${Math.round(limit.percentage)}%`}
        </span>,
        limit.resetText,
      ),
    ),
  ];

  return <PanelList rows={rows} />;
};
