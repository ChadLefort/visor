import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { chatTickets } from '@visor/shared/chats/chats';
import { lifecycleSteps } from '@visor/shared/chats/lifecycle-steps';
import { conciseResult } from '@visor/shared/chats/result-summary';
import { stageNameOf, supportsRepository } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { GENERAL_SCOPE } from '@visor/shared/tasks/scopes';
import { displayTime } from '@visor/shared/time/display-time';
import type { ConversationTodo } from '@visor/shared/todos/todos';

import type { PanelRow } from '../details/PanelList';
import { inTodoOrder, TODO_MARKS } from '../dock/todo-marks';
import { pullPage } from '../links/pages';
import { useBrowse } from '../links/useBrowse';
import { useChat } from '../screen/store';
import { StepMark } from '../window/ChatHeader';
import { Aside, Entry, fact } from './fact-rows';
import { checklistTarget, DESCRIPTION, ORIGINAL, resultTarget } from './readable';

const OUTCOMES: Record<Ticket['results'][number]['outcome'], { mark: string; color: CliColor }> = {
  completed: { mark: icons.checkmark, color: 'success' },
  skipped: { mark: '–', color: 'muted' },
  blocked: { mark: icons.warning, color: 'error' },
  returned: { mark: '↩', color: 'warn' },
};

export const chatRows = (ticket: Ticket): PanelRow[] => {
  const tickets = chatTickets(ticket);
  const linked = tickets.map(({ key }) => key).join(', ');

  return [
    fact('Directory', ticket.repository ? repositoryName(ticket.repository) : 'No project'),
    fact('Edits', ticket.workspaceMode === 'worktree' ? 'In its own worktree' : 'In the directory'),
    fact(tickets.length > 1 ? 'Tickets' : 'Ticket', linked || 'None yet'),
    ...tickets.flatMap(({ key, summary }) =>
      summary ? [{ id: `summary-${key}`, start: <Entry title={summary} color="secondary" /> }] : [],
    ),
  ];
};

export const useTicketRows = (ticket: Ticket): PanelRow[] => {
  const open = useChat((state) => state.open);
  const described = ticket.description.trim() !== '';

  return [
    {
      id: DESCRIPTION,
      start: (
        <Entry
          title={described ? conciseResult(ticket.description) : 'No description provided.'}
          color={described ? 'text' : 'muted'}
        />
      ),
      run: described ? () => open('read', DESCRIPTION) : undefined,
    },
    ...(ticket.descriptionDocument
      ? [
          {
            id: ORIGINAL,
            start: <Entry title="Original ticket document" end={<Aside>▸</Aside>} />,
            run: () => open('read', ORIGINAL),
          },
        ]
      : []),
    ...(supportsRepository(ticket)
      ? []
      : [{ id: 'scope', start: <Entry title={GENERAL_SCOPE} color="muted" /> }]),
    fact('Ticket', ticket.key),
  ];
};

export const stageRows = (ticket: Ticket): PanelRow[] =>
  lifecycleSteps(ticket).map((step, index) => ({
    id: `stage-${step.id}`,
    start: (
      <Entry
        mark={<StepMark step={step} index={index} />}
        title={step.label}
        color={step.current ? 'text' : 'secondary'}
        end={step.statusLabel && <Aside>{step.statusLabel}</Aside>}
      />
    ),
  }));

export const useChecklistRows = (todos: readonly ConversationTodo[]): PanelRow[] => {
  const hex = useHex();
  const open = useChat((state) => state.open);

  return inTodoOrder(todos).map(({ id, subject, status, detail }) => {
    const { mark, color, text } = TODO_MARKS[status];

    return {
      id: checklistTarget(id),
      start: (
        <Entry
          mark={<span fg={hex[color]}>{mark}</span>}
          title={subject}
          color={text}
          notes={detail ? [conciseResult(detail)] : []}
        />
      ),
      run: detail ? () => open('read', checklistTarget(id)) : undefined,
    };
  });
};

export const useResultRows = (ticket: Ticket): PanelRow[] => {
  const hex = useHex();
  const open = useChat((state) => state.open);
  const browse = useBrowse();

  if (!ticket.results.length) {
    return [{ id: 'no-results', start: <Entry title="No stage results yet." color="muted" /> }];
  }

  return ticket.results.flatMap(
    ({ stage, outcome, returnedTo, summary, blockers = [], recordedAt, part }): PanelRow[] => {
      const { mark, color } = OUTCOMES[outcome];
      const pull = part?.pullRequest;
      const back = returnedTo ? ` → ${stageNameOf(ticket, returnedTo)}` : '';

      return [
        {
          id: resultTarget(recordedAt),
          start: (
            <Entry
              mark={<span fg={hex[color]}>{mark}</span>}
              title={`${stageNameOf(ticket, stage)}${back}`}
              end={<Aside>{displayTime(recordedAt)}</Aside>}
              notes={[conciseResult(summary), ...blockers]}
            />
          ),
          run: () => open('read', resultTarget(recordedAt)),
        },
        ...(pull
          ? [
              {
                id: `part-${pull.url}`,
                start: <Entry mark=" " title={`Finished part: pull request #${pull.number}`} />,
                run: () => browse(pullPage(pull.url)),
              },
            ]
          : []),
      ];
    },
  );
};
