/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { useQuery } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import type { JiraTransition } from '@visor/shared/jira-panel';
import { toastViews } from '@visor/ui/toast';

import { DashboardSearchSchema } from '~/web/router/search';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { AssigneePicker, StatusMenu } from './IssueControls';
import { JiraSidebarList } from './JiraSidebarList';
import { issueOptions, transitionsOptions } from './queries';

const KEY = 'PROJ-1';

const PEOPLE = [
  { accountId: 'owner', name: 'Avery Owner' },
  { accountId: 'person-1', name: 'Blake Example' },
  { accountId: 'person-2', name: 'Casey Sample' },
];

// The moves the workflow allows from each status.
const WORKFLOW: Record<string, JiraTransition[]> = {
  'To Do': [
    { id: 'start', name: 'Start', status: 'In Progress', statusCategory: 'indeterminate' },
    { id: 'skip', name: 'Skip ahead', status: 'In Review', statusCategory: 'indeterminate' },
  ],
  'In Progress': [
    { id: 'review', name: 'Ask for review', status: 'In Review', statusCategory: 'indeterminate' },
    { id: 'stop', name: 'Stop', status: 'To Do', statusCategory: 'new' },
  ],
  'In Review': [
    { id: 'back', name: 'Back', status: 'In Progress', statusCategory: 'indeterminate' },
  ],
};

const TARGETS = Object.fromEntries(
  Object.values(WORKFLOW).flatMap((moves) => moves.map((move) => [move.id, move.status])),
);

type Held = { label: string; settle: (outcome: 'ok' | 'fail') => void };

// Jira held open: each change, and each read while `holdReads` is on, waits until the test answers
// it, so a test can look at the page while Jira is working and answer in whatever order it likes.
const heldJira = () => {
  const jira = { status: 'To Do', assignee: undefined as string | undefined };
  const held: Held[] = [];
  const state = { holdReads: false };
  const sent: string[] = [];

  const hold = (label: string) =>
    new Promise<'ok' | 'fail'>((settle) => {
      held.push({ label, settle });
    });

  const issue = () => {
    const assignee = PEOPLE.find((person) => person.accountId === jira.assignee);

    return {
      key: KEY,
      summary: 'Fixture issue',
      status: jira.status,
      type: 'Task',
      priority: 'Normal',
      updated: '2026-11-01T09:00:00Z',
      mine: jira.assignee === 'owner',
      ...(assignee ? { assignee } : {}),
    };
  };

  const write = async (label: string, change: () => void, refusal: string) => {
    sent.push(label);

    if ((await hold(label)) === 'fail') return Response.json({ error: refusal }, { status: 502 });

    change();

    return Response.json({ ok: true });
  };

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/jira/issues/board' || pathname === `/api/jira/issues/${KEY}`) {
      // What Jira had when the read started, however late it's answered.
      const read = { ...issue(), viewer: 'owner', description: '', labels: [], subtasks: [] };

      if (state.holdReads) await hold('read');

      return Response.json(pathname.endsWith(KEY) ? { ...read, comments: [] } : [read]);
    }

    if (pathname === `/api/jira/issues/${KEY}/transitions` && request.method === 'GET')
      return Response.json(WORKFLOW[jira.status] ?? []);

    if (pathname === `/api/jira/issues/${KEY}/users`) return Response.json(PEOPLE);

    if (pathname === `/api/jira/issues/${KEY}/transitions`) {
      const { id } = (await request.json()) as { id: string };

      return write(
        `move ${id}`,
        () => {
          // Jira takes a move only from the status it starts at.
          if (WORKFLOW[jira.status]?.some((move) => move.id === id))
            jira.status = TARGETS[id] ?? '';
        },
        'Jira said no: You must fill in Resolution.',
      );
    }

    if (pathname === `/api/jira/issues/${KEY}/assignee`) {
      const { accountId } = (await request.json()) as { accountId: string | null };

      return write(
        `assign ${accountId ?? 'nobody'}`,
        () => {
          jira.assignee = accountId ?? undefined;
        },
        'Jira said no: User cannot be assigned issues.',
      );
    }

    if (pathname.startsWith('/api/'))
      return Response.json({ error: 'Unexpected fixture request' }, { status: 404 });

    return undefined;
  };

  /** Waits for Jira to be asked `label`, then answers it. */
  const answer = async (label: string, outcome: 'ok' | 'fail' = 'ok') => {
    await waitFor(() => expect(held.map((entry) => entry.label)).toContain(label));

    const [entry] = held.splice(
      held.findIndex((item) => item.label === label),
      1,
    );

    entry?.settle(outcome);
  };

  return { handleRequest, jira, held, sent, state, answer };
};

// The issue as its page shows it, beside the owner's tickets in the sidebar.
const IssueFixture = () => {
  const issue = useQuery(issueOptions(KEY)).data;

  return (
    <>
      {issue && (
        <>
          <StatusMenu issue={issue} />
          <AssigneePicker issue={issue} />
        </>
      )}
      <JiraSidebarList handoffs={[]} />
    </>
  );
};

const openIssue = async (start: Partial<{ status: string; assignee: string }> = {}) => {
  const backend = heldJira();

  Object.assign(backend.jira, start);

  const view = await renderWebComponent(<IssueFixture />, {
    dashboard: null,
    validateSearch: DashboardSearchSchema,
    handleRequest: backend.handleRequest,
  });

  const statusButton = () => screen.getByRole('button', { name: /^Status: / });
  const assigneeButton = () => screen.getByRole('button', { name: /^Assignee: / });

  await waitFor(() => statusButton());

  // The status as the issue's own pill says it.
  const status = () =>
    statusButton()
      .getAttribute('aria-label')
      ?.match(/^Status: (.*)\. Change/)?.[1];

  const assignee = () =>
    assigneeButton()
      .getAttribute('aria-label')
      ?.match(/^Assignee: (.*)\. Change/)?.[1];

  // The owner's ticket in the sidebar, or nothing once it's no longer theirs.
  const row = () =>
    within(screen.getByRole('navigation', { name: 'My Jira tickets' })).queryByRole('link');

  const move = async (to: string) => {
    await view.user.click(statusButton());
    await view.user.click(await screen.findByRole('menuitem', { name: new RegExp(`^${to}`) }));
  };

  const assign = async (name: string) => {
    await view.user.click(assigneeButton());
    await view.user.click(await screen.findByRole('menuitem', { name }));
  };

  return { ...view, backend, status, assignee, row, move, assign };
};

// A refused change says so in an error toast, with Jira's reason under it.
const refused = (title: string, detail: string) =>
  waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({ kind: 'error', title, detail }),
    ),
  );

it('shows a move on the issue and in the sidebar before Jira answers', async () => {
  const f = await openIssue({ assignee: 'owner' });

  await waitFor(() => expect(f.row()?.textContent).toContain('To Do'));
  await f.move('In Progress');

  expect(f.status()).toBe('In Progress');
  expect(f.row()?.textContent).toContain('In Progress');
  expect(f.backend.held.map((entry) => entry.label)).toEqual(['move start']);
  // Nothing waits behind a spinner: the pill stays usable.
  expect(screen.getByRole('button', { name: /^Status: / }).hasAttribute('disabled')).toBe(false);

  await f.backend.answer('move start');
  await waitFor(() => expect(f.backend.jira.status).toBe('In Progress'));
  expect(f.status()).toBe('In Progress');
  expect(f.row()?.textContent).toContain('In Progress');
});

it('rolls back a move Jira refuses, in its words, and leaves an assignee change standing', async () => {
  const f = await openIssue();

  await f.move('In Progress');
  await f.assign('Blake Example');
  expect(f.status()).toBe('In Progress');
  expect(f.assignee()).toBe('Blake Example');

  await f.backend.answer('move start', 'fail');
  await refused(
    "Couldn't move PROJ-1 to In Progress",
    'Jira said no: You must fill in Resolution.',
  );
  expect(f.status()).toBe('To Do');
  expect(f.assignee()).toBe('Blake Example');

  await f.backend.answer('assign person-1');
  await waitFor(() => expect(f.backend.jira.assignee).toBe('person-1'));
  expect(f.assignee()).toBe('Blake Example');
});

it('names the person Jira would not assign and puts the old assignee back', async () => {
  const f = await openIssue({ assignee: 'person-2' });

  await waitFor(() => expect(f.assignee()).toBe('Casey Sample'));
  await f.assign('Unassign');
  expect(f.assignee()).toBe('Unassigned');

  await f.backend.answer('assign nobody', 'fail');
  await refused("Couldn't unassign PROJ-1", 'Jira said no: User cannot be assigned issues.');
  expect(f.assignee()).toBe('Casey Sample');
});

it('keeps quick assignee picks in order, past a read that started before them', async () => {
  const f = await openIssue();

  await f.assign('Assign to me');
  await f.assign('Blake Example');
  await f.assign('Casey Sample');
  expect(f.assignee()).toBe('Casey Sample');
  // Taking it from the owner takes it out of their tickets at once.
  expect(f.row()).toBeNull();
  expect(f.backend.held.map((entry) => entry.label)).toEqual(['assign owner']);

  // A read from before any change lands first, with Jira's old answer.
  f.backend.state.holdReads = true;
  void f.queryClient.refetchQueries({ queryKey: issueOptions(KEY).queryKey });
  await f.backend.answer('read');
  await waitFor(() => expect(f.queryClient.isFetching()).toBe(0));
  expect(f.assignee()).toBe('Casey Sample');

  await f.backend.answer('assign owner');
  expect(f.assignee()).toBe('Casey Sample');
  await f.backend.answer('assign person-1');
  await f.backend.answer('assign person-2');
  await f.backend.answer('read');
  await f.backend.answer('read');

  await waitFor(() => expect(f.backend.held).toEqual([]));
  expect(f.backend.jira.assignee).toBe('person-2');
  expect(f.assignee()).toBe('Casey Sample');
});

it('a move picked while another is on its way goes by its status if Jira refused the first', async () => {
  const f = await openIssue();

  // The moves from In Progress, read earlier, so they're there while the first move is pending.
  f.queryClient.setQueryData(
    transitionsOptions(KEY, 'In Progress').queryKey,
    WORKFLOW['In Progress'],
  );
  await f.move('In Progress');
  await f.move('In Review');
  expect(f.status()).toBe('In Review');
  expect(f.backend.sent).toEqual(['move start']);

  await f.backend.answer('move start', 'fail');
  // Jira is still at To Do, so the second move takes the To Do move that leads to In Review.
  await f.backend.answer('move skip');
  await waitFor(() => expect(f.backend.jira.status).toBe('In Review'));
  expect(f.status()).toBe('In Review');
  await refused(
    "Couldn't move PROJ-1 to In Progress",
    'Jira said no: You must fill in Resolution.',
  );
});

it('quick moves land in order, each on the status the one before it reached', async () => {
  const f = await openIssue();

  f.queryClient.setQueryData(
    transitionsOptions(KEY, 'In Progress').queryKey,
    WORKFLOW['In Progress'],
  );
  await f.move('In Progress');
  await f.move('In Review');

  await f.backend.answer('move start');
  await f.backend.answer('move review');
  await waitFor(() => expect(f.backend.jira.status).toBe('In Review'));
  expect(f.backend.sent).toEqual(['move start', 'move review']);
  expect(f.status()).toBe('In Review');
});
