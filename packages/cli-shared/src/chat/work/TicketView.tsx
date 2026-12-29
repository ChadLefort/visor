import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { useBrowse } from '@visor/cli-shared/navigation/useBrowse';
import { useOpenLink } from '@visor/cli-shared/navigation/useOpenLink';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { ticketPlace } from '@visor/shared/chats/chats';
import type { StartVm } from '@visor/shared/chats/chats';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { isStartableJiraIssue } from '@visor/shared/jira/jira-panel';
import type { JiraIssueDetail } from '@visor/shared/jira/jira-panel';
import { useState } from 'react';

import { startTicket } from '../backend/actions';
import { useDashboardPart } from '../backend/live';
import { usePickedRunsIn } from '../facts/usePickedRunsIn';
import { useJiraBoard } from '../links/useJiraBoard';
import { useIssue } from '../links/useWorkState';
import { RuntimePicker } from '../pickers/RuntimePicker';
import { useChat } from '../screen/store';
import { useStartQuestion } from '../start-question/useStartQuestion';
import { useOpenStarted } from './useOpenStarted';

const useStartTicket = (ticket: string) => {
  const { chats } = useApp();
  const { toast } = useToast();
  const client = useQueryClient();
  const openStarted = useOpenStarted();
  const { ask, isAsking, question } = useStartQuestion(ticket);
  const mutationKey = ['chat', 'jira-start', ticket];
  const isStarting = useIsMutating({ mutationKey }) > 0;

  const { mutate } = useMutation({
    mutationKey,
    mutationFn: (vm: StartVm) => startTicket(chats, ticket, vm),
    onSuccess: ({ key }) => openStarted(key, ticket),
    onError: (error) => toast(`Couldn't start ${ticket}. ${errorMessage(error)}`, 'error'),
  });

  return {
    isStarting: isStarting || isAsking,
    question,
    start: (picked: StartVm) => {
      const isFree = () => client.isMutating({ mutationKey }) === 0;

      if (!isFree()) return;

      ask({
        place: ticketPlace(ticket),
        picked,
        start: (vm) => {
          if (isFree()) mutate(vm);
        },
      });
    },
  };
};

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

type TicketRowsOptions = {
  ticket: string;
  picked: StartVm;
  runsIn: ReturnType<typeof usePickedRunsIn>;
  onRunsIn: () => void;
};

const useTicket = ({ ticket, picked, runsIn, onRunsIn }: TicketRowsOptions) => {
  const openChat = useChat((state) => state.openChat);
  const { isStarting, start, question } = useStartTicket(ticket);

  const browse = useBrowse();
  const openLink = useOpenLink();
  const { jira } = useApp().definition;
  const { data: issue, error } = useIssue(ticket);

  const { going, startable } = useStartable(ticket, issue);
  const url = issue?.url;

  const starts: PickerItem[] = [
    ...(runsIn.choices.length
      ? [{ id: 'runs-in', key: 'r', label: 'Runs in', detail: runsIn.label, run: onRunsIn }]
      : []),
    {
      id: 'start',
      key: 's',
      label: isStarting ? 'Starting...' : 'Start in Work',
      run: () => start(picked),
    },
  ];

  const open = { id: 'open', key: 'o', label: 'Open its work', run: () => openChat(ticket) };

  const items: PickerItem[] = [
    ...(going ? [open] : []),
    ...(startable ? starts : []),
    {
      id: 'page',
      key: 'v',
      label: jira ? 'Open the ticket' : 'Open in the app',
      detail: 'comments, status, assignee',
      run: () => openLink({ kind: 'jira', key: ticket }),
    },
    ...(url ? [{ id: 'jira', key: 'b', label: 'Open in Jira', run: () => browse(url) }] : []),
  ];

  return { issue, error, items, question };
};

type TicketViewProps = { id: string; onLeave: () => void };

export const TicketView = ({ id: ticket, onLeave }: TicketViewProps) => {
  const [picked, setPicked] = useState<StartVm>();
  const [choosing, setChoosing] = useState(false);
  const runsIn = usePickedRunsIn(ticketPlace(ticket), picked);

  const { issue, error, items, question } = useTicket({
    ticket,
    picked,
    runsIn,
    onRunsIn: () => setChoosing(true),
  });

  if (question) return question;

  if (choosing) {
    const done = () => setChoosing(false);

    return (
      <RuntimePicker
        about={ticket}
        choices={runsIn.choices.map((choice) => ({ ...choice, id: choice.vm ?? 'host' }))}
        picked={runsIn.vm ?? 'host'}
        onPick={({ vm }) => {
          setPicked(vm);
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
