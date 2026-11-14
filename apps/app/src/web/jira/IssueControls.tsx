import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { JiraIssueDetail, JiraPerson } from '@visor/shared/jira-panel';
import { call, errorText } from '@visor/ui/api';
import { keepDeleteKeys } from '@visor/ui/autocomplete-keys';
import { Button, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { ChevronDown, UserMinus, UserRound } from 'lucide-react';
import { type FC, useState } from 'react';
import {
  Autocomplete,
  DialogTrigger,
  Menu,
  MenuItem,
  MenuTrigger,
  SearchField,
  Text,
} from 'react-aria-components';

import { useOptimisticChanges } from '@/web/shared/useOptimisticChanges';

import {
  applyAssignee,
  applyStatus,
  type AssigneeChange,
  assigneeChanges,
  AssigneeChangeSchema,
  confirmIssueChange,
  rereadIssue,
  type StatusChange,
  statusChanges,
  StatusChangeSchema,
} from './issue-changes';
import { JiraStatusDot } from './JiraStatus';
import { PersonAvatar } from './PersonAvatar';
import { assignableOptions, issueOptions, issues, transitionsOptions } from './queries';
import { statusStage } from './status';
import { useJiraBoard } from './useJiraBoard';
import '@/web/runs/assets/toolbar.css';
import '@/web/shared/assets/stage.css';
import './assets/status.css';

/**
 * Moves show on the issue at once and go to Jira behind it, one at a time. A move picked while an
 * earlier one was on its way was read from where that one leads, so if Jira ends up elsewhere it
 * goes by the status it leads to. Whatever Visor does when an issue changes lanes waits for Jira.
 */
const useStatusChanges = (reported: JiraIssueDetail) => {
  const client = useQueryClient();
  const { key } = reported;

  const { pending, push } = useOptimisticChanges({
    mutationKey: statusChanges(key),
    schema: StatusChangeSchema,
    send: async ({ id, from, status }: StatusChange) => {
      const now = client.getQueryData(issueOptions(key).queryKey)?.status ?? from;

      const transition =
        now === from
          ? id
          : (await client.fetchQuery(transitionsOptions(key, now))).find(
              (item) => item.status === status,
            )?.id;

      if (!transition) throw new Error(`Jira has no move from ${now} to ${status}.`);

      return call(issues[':key'].transitions.$post({ param: { key }, json: { id: transition } }));
    },
    confirm: (queries, change) => confirmIssueChange(queries, change, applyStatus),
    failed: ({ status }) => `move ${key} to ${status}`,
    retry: true,
    refresh: (queries) => rereadIssue(queries, key),
  });

  return {
    issue: pending.reduce(applyStatus, reported),
    moving: pending.length > 0,
    push,
  };
};

// The status pill opens the moves the issue's workflow allows from here.
export const StatusMenu: FC<{ issue: JiraIssueDetail }> = ({ issue: reported }) => {
  const [open, setOpen] = useState(false);
  const board = useJiraBoard();
  const { issue, moving, push } = useStatusChanges(reported);

  // Jira lists the moves from where it is, so while one is on its way only moves already read
  // from where it leads are offered.
  const transitions = useQuery({
    ...transitionsOptions(issue.key, issue.status),
    enabled: open && !moving,
  });

  const choices = (transitions.data ?? []).filter((item) => item.status !== issue.status);

  const note =
    moving && !transitions.data
      ? 'Waiting for Jira to finish the last move…'
      : transitions.isPending
        ? 'Reading statuses…'
        : 'No other statuses from here.';

  return (
    <>
      <MenuTrigger isOpen={open} onOpenChange={setOpen}>
        <Button
          className="issue-status-pill issue-status-button"
          data-stage={statusStage(issue.status, board, issue.statusCategory)}
          aria-label={`Status: ${issue.status}. Change status`}
        >
          {issue.status}
          <ChevronDown size={14} aria-hidden="true" />
        </Button>
        <ResponsivePopover
          title="Move to status"
          className="run-actions-popover"
          placement="bottom start"
        >
          <Menu
            className="run-actions-menu"
            aria-label="Move to status"
            items={choices}
            onAction={(id) => {
              const item = choices.find((choice) => choice.id === id);

              if (item)
                push({
                  key: issue.key,
                  id: item.id,
                  from: issue.status,
                  status: item.status,
                  ...(item.statusCategory ? { statusCategory: item.statusCategory } : {}),
                });
            }}
            renderEmptyState={() => <p className="picker-note">{note}</p>}
          >
            {(item) => (
              <MenuItem id={item.id} textValue={item.status}>
                <JiraStatusDot status={item.status} category={item.statusCategory} />
                <Text slot="label">{item.status}</Text>
                {item.name !== item.status && <Text slot="description">{item.name}</Text>}
              </MenuItem>
            )}
          </Menu>
        </ResponsivePopover>
      </MenuTrigger>
      {transitions.error && <ErrorNotice>{errorText(transitions.error)}</ErrorNotice>}
    </>
  );
};

const PersonLabel: FC<{ person?: JiraPerson }> = ({ person }) =>
  person ? (
    <span className="aside-person">
      <PersonAvatar person={person} />
      {person.name}
    </span>
  ) : (
    <span className="panel-muted">Unassigned</span>
  );

type Choice = { id: string; person?: JiraPerson; label: string };

const ChoiceIcon: FC<{ id: string }> = ({ id }) =>
  id === 'none' ? (
    <UserMinus size={16} aria-hidden="true" />
  ) : (
    <UserRound size={16} aria-hidden="true" />
  );

// Search the people who can work on the issue, or assign it to yourself or nobody.
const AssigneeSearch: FC<{
  issue: JiraIssueDetail;
  onPick: (person: JiraPerson | null) => void;
}> = ({ issue, onPick }) => {
  const [query, setQuery] = useState('');

  const people = useQuery({
    ...assignableOptions(issue.key, query.trim()),
    placeholderData: keepPreviousData,
  });

  const quick: Choice[] = [
    ...(issue.assignee?.accountId === issue.viewer ? [] : [{ id: 'me', label: 'Assign to me' }]),
    ...(issue.assignee ? [{ id: 'none', label: 'Unassign' }] : []),
  ];

  const found = (people.data ?? [])
    .filter((person) => person.accountId !== issue.assignee?.accountId)
    .map((person) => ({ id: person.accountId, person, label: person.name }));

  return (
    <Autocomplete inputValue={query} onInputChange={setQuery}>
      <SearchField className="picker-search field-ring" aria-label="Search people" autoFocus>
        <Input noPasswordManager placeholder="Search people" onKeyDownCapture={keepDeleteKeys} />
      </SearchField>
      <Menu
        className="run-actions-menu"
        aria-label="Assignee"
        items={query.trim() ? found : [...quick, ...found]}
        onAction={(id) => {
          if (id === 'none') onPick(null);
          // Named once the list has them; until Jira answers, "You" stands in.
          else if (id === 'me')
            onPick(
              people.data?.find((person) => person.accountId === issue.viewer) ?? {
                accountId: issue.viewer,
                name: 'You',
              },
            );
          else {
            const picked = found.find((choice) => choice.id === id);

            if (picked) onPick(picked.person);
          }
        }}
        renderEmptyState={() => (
          <p className="picker-note">{people.isPending ? 'Reading people…' : 'Nobody matches.'}</p>
        )}
      >
        {(choice) => (
          <MenuItem id={choice.id} textValue={choice.label}>
            {choice.person ? (
              <PersonAvatar person={choice.person} size={16} />
            ) : (
              <ChoiceIcon id={choice.id} />
            )}
            <Text slot="label">{choice.label}</Text>
          </MenuItem>
        )}
      </Menu>
    </Autocomplete>
  );
};

const useAssigneeChanges = (reported: JiraIssueDetail) => {
  const { key, viewer } = reported;

  const { pending, push } = useOptimisticChanges({
    mutationKey: assigneeChanges(key),
    schema: AssigneeChangeSchema,
    send: ({ assignee }: AssigneeChange) =>
      call(
        issues[':key'].assignee.$post({
          param: { key },
          json: { accountId: assignee?.accountId ?? null },
        }),
      ),
    confirm: (queries, change) => confirmIssueChange(queries, change, applyAssignee),
    failed: ({ assignee, mine }) =>
      assignee ? `assign ${key} to ${mine ? 'you' : assignee.name}` : `unassign ${key}`,
    retry: true,
    refresh: (queries) => rereadIssue(queries, key),
  });

  const assign = (assignee: JiraPerson | null) =>
    push({ key, assignee, mine: assignee?.accountId === viewer });

  return { issue: pending.reduce(applyAssignee, reported), assign };
};

export const AssigneePicker: FC<{ issue: JiraIssueDetail }> = ({ issue: reported }) => {
  const [open, setOpen] = useState(false);
  const { issue, assign } = useAssigneeChanges(reported);

  return (
    <DialogTrigger isOpen={open} onOpenChange={setOpen}>
      <Button
        className="issue-assignee-button"
        aria-label={`Assignee: ${issue.assignee?.name ?? 'Unassigned'}. Change assignee`}
      >
        <PersonLabel person={issue.assignee} />
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      <ResponsivePopover
        title="Assign"
        className="run-actions-popover"
        placement="bottom start"
        dialogClassName="picker-dialog"
      >
        <AssigneeSearch
          issue={issue}
          onPick={(person) => {
            setOpen(false);
            assign(person);
          }}
        />
      </ResponsivePopover>
    </DialogTrigger>
  );
};
