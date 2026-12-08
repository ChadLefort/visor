import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import type { WorkStage } from '@visor/shared/github/work-stage';
import { statusStage } from '@visor/shared/jira/jira-boards';
import { boardStage, boardStatusNames, JIRA_END_STAGES } from '@visor/shared/jira/jira-panel';
import type { JiraBoard, JiraIssue, JiraStage } from '@visor/shared/jira/jira-panel';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import { JiraIcon } from '@visor/ui/marks/BrandIcons';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import type { FC } from 'react';

import { ConversationRowContent } from '~/web/conversation-list/ConversationRowContent';
import { useSidebarSearchState } from '~/web/router/sidebar-search-state';
import { valueOptions } from '~/web/shared/filters/filters';
import { SidebarFilters, SidebarSearch } from '~/web/shared/SidebarSearch';
import { SidebarListSkeleton } from '~/web/shell/SidebarListSkeleton';

import { usePendingIssueChanges } from './issue-changes';
import { JiraStatus } from './JiraStatus';
import { useBoardIssuesOptions } from './useBoardIssues';
import { useJiraBoard } from './useJiraBoard';
import './assets/status.css';

const statusOrder = (board: JiraBoard, status: string) => {
  const statuses = boardStatusNames(board);
  const index = statuses.indexOf(status);

  return index < 0 ? statuses.length : index;
};

const WAITING = new Map<JiraStage, string>([
  ['review', 'Waiting on review'],
  ['testing', 'Waiting on QA'],
  ['merged', 'Waiting to deploy'],
]);

const waitingOn = (board: JiraBoard, issue: JiraIssue) => {
  const stage = boardStage(board, issue);

  return stage && WAITING.get(stage);
};

const COMPLETED = new Set<WorkStage>(JIRA_END_STAGES);

type JiraSidebarListProps = {
  handoffs: NeedsYouItem[];
  onNavigate?: () => void;
};

const useJiraSidebar = (handoffs: NeedsYouItem[]) => {
  const board = useQuery(useBoardIssuesOptions());
  const lanes = useJiraBoard();
  const shown = usePendingIssueChanges();

  const {
    query: filter,
    setQuery: setFilter,
    filter: status,
    setFilter: setStatus,
  } = useSidebarSearchState('jira');

  const mine = shown(board.data ?? []).filter((issue) => issue.mine);

  const actions = new Map(
    handoffs.flatMap((item): [string, string][] => (item.key ? [[item.key, item.action]] : [])),
  );

  const typed = mine
    .filter((issue) => `${issue.key} ${issue.summary}`.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => statusOrder(lanes, a.status) - statusOrder(lanes, b.status));

  const statuses = valueOptions(typed, (issue) => issue.status).sort(
    (a, b) => statusOrder(lanes, a.id) - statusOrder(lanes, b.id),
  );

  // A status none of your issues has any more lets go, so the list never sticks empty.
  const chosen = status.filter((id) => statuses.some((option) => option.id === id));
  const wanted = new Set(chosen);

  // Unsearched, My tickets is what's still active and not already under Needs you.
  const active = (issue: JiraIssue) =>
    !actions.has(issue.key) &&
    !COMPLETED.has(statusStage(issue.status, lanes, issue.statusCategory));

  const visible = typed.filter((issue) =>
    wanted.size ? wanted.has(issue.status) : Boolean(filter) || active(issue),
  );

  const waiting = (issue: JiraIssue) => actions.get(issue.key) ?? waitingOn(lanes, issue);

  return { board, filter, setFilter, setStatus, mine, typed, statuses, chosen, visible, waiting };
};

type TicketRowProps = {
  issue: JiraIssue;
  selected: boolean;
  waiting?: string;
  onNavigate?: () => void;
};

const TicketRow: FC<TicketRowProps> = ({ issue, selected, waiting, onNavigate }) => {
  const board = useJiraBoard();

  return (
    <Link
      to="/jira/$key"
      params={{ key: issue.key }}
      className={`ticket-item jira-ticket-item ${selected ? 'selected' : ''}`}
      aria-current={selected ? 'page' : undefined}
      onClick={onNavigate}
      {...{ [VIM.item]: true }}
    >
      <ConversationRowContent
        inlineHeader
        header={
          <>
            <span className="mono">{issue.key}</span>
            {/* Compact rows have no room for the badge, so a Jira icon in the status's color stands
        in front of the key, like a pull request's; the name is in the tooltip. */}
            <span
              className="jira-ticket-mark"
              data-stage={statusStage(issue.status, board, issue.statusCategory)}
              title={issue.status}
            >
              <JiraIcon size={16} />
            </span>
            <JiraStatus status={issue.status} category={issue.statusCategory} />
          </>
        }
        summary={issue.summary}
        detailClassName="jira-waiting"
        detail={waiting && <>{waiting}</>}
      />
    </Link>
  );
};

export const JiraSidebarList: FC<JiraSidebarListProps> = ({ handoffs, onNavigate }) => {
  const params: { key?: string } = useParams({ strict: false });

  const { board, filter, setFilter, setStatus, mine, typed, statuses, chosen, visible, waiting } =
    useJiraSidebar(handoffs);

  return (
    <>
      <SidebarSearch
        label="Search my Jira tickets"
        placeholder="Search my tickets…"
        value={filter}
        onChange={setFilter}
      >
        <SidebarFilters
          label="Filter my Jira tickets"
          options={statuses}
          total={typed.length}
          value={chosen}
          onChange={setStatus}
        />
      </SidebarSearch>
      <div className="sidebar-content">
        <div className="ticket-heading" data-list-heading>
          <span className="nav-heading">
            My tickets <span className="subtle-count">{visible.length}</span>
          </span>
        </div>
        <nav className="ticket-list" aria-label="My Jira tickets">
          {visible.map((issue) => (
            <TicketRow
              key={issue.key}
              issue={issue}
              selected={params.key === issue.key}
              waiting={waiting(issue)}
              onNavigate={onNavigate}
            />
          ))}
          {board.isPending && <SidebarListSkeleton label="Reading Jira" search={false} />}
          {board.isError && <p className="sidebar-empty">Jira is unavailable.</p>}
          {board.isSuccess && visible.length === 0 && (
            <p className="sidebar-empty">
              {filter || chosen.length
                ? 'No matching tickets.'
                : mine.length
                  ? 'No other active tickets.'
                  : 'Nothing on the board is assigned to you.'}
            </p>
          )}
        </nav>
      </div>
    </>
  );
};
