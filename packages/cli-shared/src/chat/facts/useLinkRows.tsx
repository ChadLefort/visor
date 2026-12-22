import { checkColor, checkIcon } from '@visor/cli-shared/features/github/status';
import { useCopy } from '@visor/cli-shared/hooks/useCopy';
import { useOpenLink } from '@visor/cli-shared/navigation/useOpenLink';
import { providerColors, useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { useStageColor } from '@visor/cli-shared/theme/stage-color';
import { PUSH_HOLD } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { CHECK_STATE } from '@visor/shared/ci/checks';
import type { GithubCheckState } from '@visor/shared/github/github';
import { pullStage, pullStatusLabel } from '@visor/shared/github/github-stage';
import { pullLabel } from '@visor/shared/github/pull-label';
import type { WorkStage } from '@visor/shared/github/work-stage';
import { linksOf, ticketPulls } from '@visor/shared/home/dashboard';
import { statusStage } from '@visor/shared/jira/jira-boards';

import { useJiraBoard } from '../links/useJiraBoard';
import { useIssues, usePulls } from '../links/useWorkState';
import { useChat } from '../screen/store';
import type { PanelRow } from '../window/PanelList';
import { Aside, Entry } from './fact-rows';

const Status = ({ stage, label }: { stage: WorkStage; label: string }) => {
  const colorOf = useStageColor();

  return (
    <Aside>
      <span fg={colorOf(stage)}>{icons.circleFilled}</span>
      {` ${label}`}
    </Aside>
  );
};

const CheckState = ({ state }: { state: GithubCheckState }) => {
  const hex = useHex();

  return (
    <Aside>
      <span fg={checkColor(hex, state)}>{checkIcon(state)}</span>
      {` ${CHECK_STATE[state].label}`}
    </Aside>
  );
};

const useRowCopies = () => {
  const copy = useCopy();
  const focus = useChat((state) => state.focus);

  return (name: string, link?: string): Pick<PanelRow, 'moves' | 'menu'> => ({
    menu: () => focus('details'),
    moves: [
      { key: 'y', label: `Copy ${name}`, run: () => copy(name) },
      ...(link ? [{ key: 'Y', label: 'Copy link', run: () => copy(link) }] : []),
    ],
  });
};

const useJiraRows = (ticket: Ticket) => {
  const openLink = useOpenLink();
  const copies = useRowCopies();
  const tickets = linksOf(ticket).tickets.map(({ id }) => id);
  const issues = useIssues(tickets);
  const board = useJiraBoard();

  return tickets.map((key, index): PanelRow => {
    const issue = issues[index];

    return {
      id: `ticket-${key}`,
      start: (
        <Entry
          mark={<span fg={providerColors.jira}>{icons.jira}</span>}
          title={key}
          end={
            issue && (
              <Status
                stage={statusStage(issue.status, board, issue.statusCategory)}
                label={issue.status}
              />
            )
          }
        />
      ),
      run: () => openLink({ kind: 'jira', key }),
      ...copies(key, issue?.url),
    };
  });
};

const usePullRows = (ticket: Ticket) => {
  const hex = useHex();
  const openLink = useOpenLink();
  const copies = useRowCopies();
  const open = useChat((state) => state.open);
  const pulls = ticketPulls(ticket);
  const details = usePulls(pulls.map(({ url }) => url));

  return pulls.flatMap((pull, index): PanelRow[] => {
    const shown = details[index]?.pull;

    return [
      {
        id: `pull-${pull.url}`,
        start: (
          <Entry
            mark={<span fg={hex.secondary}>{icons.pullRequest}</span>}
            title={pullLabel(pull, pulls)}
            under={shown && <Status stage={pullStage(shown)} label={pullStatusLabel(shown)} />}
          />
        ),
        run: () => openLink(pull.url),
        ...copies(`#${pull.number}`, pull.url),
      },
      ...(shown
        ? [
            {
              id: `checks-${pull.url}`,
              start: <Entry mark=" " title="Checks" end={<CheckState state={shown.checks} />} />,
              run: () => open('checks', pull.url),
            },
          ]
        : []),
    ];
  });
};

export const useLinkRows = (ticket: Ticket): PanelRow[] => {
  const hex = useHex();
  const jira = useJiraRows(ticket);
  const pulls = usePullRows(ticket);

  const hold = {
    id: 'push-hold',
    start: (
      <Entry
        mark={<span fg={hex.warn}>{icons.pause}</span>}
        title={PUSH_HOLD.title}
        notes={[PUSH_HOLD.about]}
      />
    ),
  };

  return [...jira, ...pulls, ...(ticket.pushHold ? [hold] : [])];
};
