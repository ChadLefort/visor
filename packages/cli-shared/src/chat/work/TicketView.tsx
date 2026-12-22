import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { START_RUNTIME_WORDS } from '@visor/shared/chats/workspace-runtimes';
import type { StartRuntime } from '@visor/shared/chats/workspace-runtimes';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { isStartableJiraIssue } from '@visor/shared/jira/jira-panel';
import type { JiraIssueDetail } from '@visor/shared/jira/jira-panel';
import { objectKeys } from '@visor/shared/object-keys';
import { useState } from 'react';

import { startTicket } from '../backend/actions';
import { useDashboardPart } from '../backend/live';
import { ticketPage } from '../links/pages';
import { useBrowse } from '../links/useBrowse';
import { useIssue } from '../links/useWorkState';
import { Picker } from '../palette/Picker';
import type { PickerItem } from '../palette/Picker';
import { useChat } from '../screen/store';
import { useJiraBoard } from './useMyTickets';
import { useOpenStarted } from './useOpenStarted';

const useStartTicket = (ticket: string) => {
  const { chats } = useApp();
  const { toast } = useToast();
  const client = useQueryClient();
  const openStarted = useOpenStarted();
  const mutationKey = ['chat', 'jira-start', ticket];
  const isStarting = useIsMutating({ mutationKey }) > 0;

  const { mutate } = useMutation({
    mutationKey,
    mutationFn: (runtime: StartRuntime) => startTicket(chats, ticket, runtime),
    onSuccess: ({ key }) => openStarted(key, ticket),
    onError: (error) => toast(`Couldn't start ${ticket}. ${errorMessage(error)}`, 'error'),
  });

  return {
    isStarting,
    start: (runtime: StartRuntime) => {
      if (client.isMutating({ mutationKey }) === 0) mutate(runtime);
    },
  };
};

type RuntimePickerProps = {
  ticket: string;
  runtime: StartRuntime;
  onPick: (runtime: StartRuntime) => void;
  onLeave: () => void;
};

const RuntimePicker = ({ ticket, runtime, onPick, onLeave }: RuntimePickerProps) => (
  <Picker
    title="Workspace runtime"
    about={ticket}
    searchable={false}
    initial={runtime}
    empty=""
    onLeave={onLeave}
    items={objectKeys(START_RUNTIME_WORDS).map((id) => ({
      id,
      label: START_RUNTIME_WORDS[id].label,
      detail: START_RUNTIME_WORDS[id].description,
      current: id === runtime,
      run: () => onPick(id),
    }))}
  />
);

const ticketNote = ({ summary, description }: JiraIssueDetail) =>
  [summary, description.trim() || 'No description.'].join('\n\n');

const useStartable = (ticket: string, issue: JiraIssueDetail | undefined) => {
  const board = useJiraBoard();

  const going = useDashboardPart((dashboard) =>
    conversationsOf(dashboard).some(({ key }) => key === ticket),
  );

  const startable =
    issue !== undefined &&
    isStartableJiraIssue(board, {
      key: issue.key,
      status: issue.status,
      statusId: issue.statusId,
      assigneeAccountId: issue.assignee?.accountId,
      viewer: issue.viewer,
      started: issue.started === true || going,
    });

  return { going, startable };
};

type TicketRowsOptions = { ticket: string; runtime: StartRuntime; onRuntime: () => void };

const useTicket = ({ ticket, runtime, onRuntime }: TicketRowsOptions) => {
  const openChat = useChat((state) => state.openChat);
  const { isStarting, start } = useStartTicket(ticket);

  const browse = useBrowse();
  const { data: issue, error } = useIssue(ticket);

  const { going, startable } = useStartable(ticket, issue);
  const url = issue?.url;

  const starts: PickerItem[] = [
    {
      id: 'runtime',
      key: 'r',
      label: 'Workspace runtime',
      detail: START_RUNTIME_WORDS[runtime].label,
      run: onRuntime,
    },
    {
      id: 'start',
      key: 's',
      label: isStarting ? 'Starting...' : 'Start in Work',
      run: () => start(runtime),
    },
  ];

  const open = { id: 'open', key: 'o', label: 'Open its work', run: () => openChat(ticket) };

  const items: PickerItem[] = [
    ...(going ? [open] : []),
    ...(startable ? starts : []),
    {
      id: 'page',
      key: 'v',
      label: 'Open in the app',
      detail: 'comments, status, assignee',
      run: () => browse(ticketPage(ticket)),
    },
    ...(url ? [{ id: 'jira', key: 'b', label: 'Open in Jira', run: () => browse(url) }] : []),
  ];

  return { issue, error, items };
};

type TicketViewProps = { ticket: string; onLeave: () => void };

export const TicketView = ({ ticket, onLeave }: TicketViewProps) => {
  const [runtime, setRuntime] = useState<StartRuntime>('project');
  const [choosing, setChoosing] = useState(false);

  const { issue, error, items } = useTicket({
    ticket,
    runtime,
    onRuntime: () => setChoosing(true),
  });

  if (choosing) {
    const done = () => setChoosing(false);

    return (
      <RuntimePicker
        ticket={ticket}
        runtime={runtime}
        onPick={(picked) => {
          setRuntime(picked);
          done();
        }}
        onLeave={done}
      />
    );
  }

  return (
    <Picker
      title={ticket}
      about={issue && `${issue.status}  ${issue.type}`}
      wide
      searchable={false}
      note={issue && ticketNote(issue)}
      empty={error ? errorMessage(error) : issue ? '' : 'Reading the ticket...'}
      onLeave={onLeave}
      items={items}
    />
  );
};
