/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { Outlet } from '@tanstack/react-router';
import { act, screen, waitFor, within } from '@testing-library/react';
import type { GithubMergeStatus, GithubPullDetail } from '@visor/shared/github';
import { toastViews } from '@visor/ui/toast';

import { renderWebComponent } from '@/web/testing/render.fixture';

import { PULL_READY_PATH, pullReadyClient, pullReadyRoutes } from './PullReady.fixture';
import { pullHistoryOptions } from './queries';

const detail = (): GithubPullDetail => ({
  pull: {
    repository: 'fixture/ready',
    number: 1,
    title: 'Ready fixture',
    url: 'https://github.com/fixture/ready/pull/1',
    author: 'fixture',
    draft: true,
    state: 'open',
    branch: 'ready',
    base: 'main',
    additions: 0,
    deletions: 0,
    review: 'none',
    mergeable: 'unknown',
    checks: 'none',
    labels: [],
    updatedAt: '2026-10-30T12:00:00Z',
    stage: 'new',
    statusLabel: 'Draft',
  },
  merge: {
    methods: ['SQUASH'],
    preferred: 'SQUASH',
    status: 'draft',
    bypass: false,
    head: 'a'.repeat(40),
  },
  reviewers: [],
  viewer: 'fixture',
  editable: true,
  labelable: false,
  checks: [],
  comments: [],
  threads: [],
  body: 'Local fixture only.',
});

const DRAFT = 'Status: Draft. Change status';
const OPEN = 'Status: Open. Change status';
const CLOSED = 'Status: Closed. Change status';

const STATUS_ACTIONS = ['ready', 'draft', 'close', 'reopen'];

// The lists and tickets a pull shows in, which a change to it refreshes.
const LISTS = [
  ['github', 'pulls'],
  ['github', 'search', 'draft'],
  ['github', 'ticket', 'FIX-1'],
];

// GitHub as the page sees it: each status change waits for the test to answer it, in turn, and while
// `holdReads` is on so does each read of the pull, answering with what GitHub had when it started.
const backend = (data: GithubPullDetail) => {
  const writes: string[] = [];
  const held: ((outcome: 'ok' | 'fail') => void)[] = [];
  const reads: (() => void)[] = [];
  const state = { holdReads: false, reads: 0 };

  const handleRequest = async (request: Request) => {
    const path = new URL(request.url).pathname;

    const action = path.match(/^\/api\/github\/pulls\/fixture\/ready\/1\/(\w+)$/)?.[1];

    if (action && STATUS_ACTIONS.includes(action) && request.method === 'POST') {
      writes.push(path);

      const outcome = await new Promise<'ok' | 'fail'>((settle) => {
        held.push(settle);
      });

      if (outcome === 'fail')
        return Response.json({ error: 'Fixture GitHub refusal' }, { status: 502 });

      if (action === 'close' || action === 'reopen') {
        data.pull.state = action === 'close' ? 'closed' : 'open';
      } else {
        data.pull.draft = action === 'draft';
        data.merge.status = data.pull.draft ? 'draft' : 'clean';
      }

      return Response.json({ ok: true });
    }

    if (path === '/api/github/pulls/fixture/ready/1/merge' && request.method === 'POST') {
      writes.push(path);

      return Response.json({ status: 'merged' });
    }

    if (path === '/api/github/pulls/fixture/ready/1') {
      state.reads += 1;

      const answer = structuredClone(data);

      if (state.holdReads)
        await new Promise<void>((resolve) => {
          reads.push(resolve);
        });

      return Response.json(answer);
    }

    if (path.endsWith('/diff')) return Response.json({ patch: '' });

    if (path.startsWith('/api/'))
      return Response.json({ error: 'Unexpected fixture request' }, { status: 404 });

    return undefined;
  };

  /** Answers the oldest status change GitHub is working on, once it has been asked. */
  const answer = async (outcome: 'ok' | 'fail' = 'ok') => {
    await waitFor(() => expect(held.length).toBeGreaterThan(0));
    held.shift()?.(outcome);
  };

  /** Answers the oldest held read. */
  const answerRead = async () => {
    await waitFor(() => expect(reads.length).toBeGreaterThan(0));
    reads.shift()?.();
  };

  return { handleRequest, writes, held, state, answer, answerRead };
};

const openPull = async (data = detail()) => {
  const github = backend(data);
  const queryClient = pullReadyClient();

  const view = await renderWebComponent(<Outlet />, {
    dashboard: null,
    queryClient,
    route: PULL_READY_PATH,
    routes: pullReadyRoutes,
    handleRequest: github.handleRequest,
  });

  await screen.findByRole('heading', { name: /Ready fixture/ });

  const status = (name: string) => screen.queryByRole<HTMLButtonElement>('button', { name });

  const aside = () => {
    const element = document.querySelector<HTMLElement>('.page-aside');

    if (!element) throw new Error('The page aside is missing.');

    return element;
  };

  const sidebar = () =>
    within(aside()).queryByRole<HTMLButtonElement>('button', { name: 'Mark ready for review' });

  const merge = () =>
    within(aside()).queryByRole<HTMLButtonElement>('button', { name: 'Squash and merge' });

  // The status menu clicks one of its items, as a pointer does.
  const choose = async (name: string, option: string) => {
    const trigger = status(name);

    if (!trigger) throw new Error(`The ${name} button is missing.`);

    const menu = view.aria.createTester('Menu', { root: trigger, interactionType: 'mouse' });

    await menu.open();
    await menu.toggleOptionSelection({ option });
  };

  const invalidated = () =>
    LISTS.every((key) => queryClient.getQueryState(key)?.isInvalidated === true);

  return { ...view, ...github, data, status, aside, sidebar, merge, choose, invalidated };
};

// How the menu and sidebar button fit, the phone sheets and where keyboard focus lands in the menu
// are in PullReady.browser.ts.

// A refused change says so in an error toast, with GitHub's reason under it.
const refused = (title: string, detail: string) =>
  waitFor(() => {
    const found = Object.values(toastViews.getState()).find((view) => view.title === title);

    expect(found).toEqual(expect.objectContaining({ kind: 'error', detail }));

    if (!found) throw new Error(`No toast says ${title}.`);

    return found;
  });

it('marks ready at once, while the merge waits for GitHub to say it can', async () => {
  const f = await openPull();

  await f.choose(DRAFT, 'Mark ready for review');

  expect(f.status(OPEN)?.disabled).toBe(false);
  expect(f.sidebar()).toBeNull();
  expect(f.writes).toEqual(['/api/github/pulls/fixture/ready/1/ready']);
  // GitHub decides whether it can merge, so the merge button doesn't come on with the badge.
  expect(f.aside().textContent).toContain('Checking whether it can merge');
  expect(f.merge()?.disabled).toBe(true);

  await f.answer();
  await waitFor(() => expect(f.merge()?.disabled).toBe(false));
  expect(f.status(OPEN)).not.toBeNull();
  expect(f.invalidated()).toBe(true);
});

it('goes back to a draft when GitHub refuses, saying so, and can be tried again', async () => {
  const f = await openPull();

  await f.choose(DRAFT, 'Mark ready for review');
  expect(f.status(OPEN)).not.toBeNull();

  await f.answer('fail');

  const failed = await refused("Couldn't mark #1 ready for review", 'Fixture GitHub refusal');

  expect(f.status(DRAFT)).not.toBeNull();
  expect(f.data.pull.draft).toBe(true);

  // The toast's Try again asks GitHub for the same change.
  const { action } = failed;

  if (!action) throw new Error('The toast offers no Try again.');

  act(() => action.onPress());
  await waitFor(() => expect(f.status(OPEN)).not.toBeNull());
  await f.answer();
  await waitFor(() => expect(f.data.pull.draft).toBe(false));
  expect(f.status(OPEN)).not.toBeNull();
});

it('turning an open pull back into a draft stops its merge at once', async () => {
  const data = detail();

  data.pull.draft = false;
  data.merge.status = 'clean';

  const f = await openPull(data);

  expect(f.merge()?.disabled).toBe(false);
  await f.choose(OPEN, 'Convert to draft');
  expect(f.status(DRAFT)).not.toBeNull();
  expect(f.sidebar()).not.toBeNull();
  expect(f.merge()?.disabled).toBe(true);
  expect(f.aside().textContent).toContain('Drafts can’t be merged');

  await f.answer('fail');
  await refused("Couldn't turn #1 back into a draft", 'Fixture GitHub refusal');
  expect(f.status(OPEN)).not.toBeNull();
  expect(f.merge()?.disabled).toBe(false);
});

it('quick changes go to GitHub in order and end where the last click left it', async () => {
  const f = await openPull();

  await f.choose(DRAFT, 'Mark ready for review');
  await f.choose(OPEN, 'Convert to draft');
  await f.choose(DRAFT, 'Mark ready for review');
  expect(f.status(OPEN)).not.toBeNull();
  // One at a time, so GitHub's check that it's a draft holds for each.
  expect(f.writes).toHaveLength(1);

  // A read from before any change lands after the first, with GitHub's old answer.
  f.state.holdReads = true;
  void f.queryClient.refetchQueries({ queryKey: ['github', 'pull', 'fixture/ready', 1] });
  await f.answer();
  await f.answerRead();
  expect(f.status(OPEN)).not.toBeNull();

  await f.answer();
  await f.answer();
  await waitFor(() => expect(f.held).toEqual([]));
  f.state.holdReads = false;
  await f.answerRead();
  await waitFor(() => expect(f.queryClient.isFetching()).toBe(0));
  expect(f.writes.map((path) => path.split('/').at(-1))).toEqual(['ready', 'draft', 'ready']);
  expect(f.data.pull.draft).toBe(false);
  expect(f.status(OPEN)).not.toBeNull();
  expect(f.sidebar()).toBeNull();
});

it('a merge refreshes the lists and tickets the pull shows in', async () => {
  const data = detail();

  data.pull.draft = false;
  data.merge.status = 'clean';

  const f = await openPull(data);

  await f.user.click(screen.getByRole('button', { name: 'Squash and merge' }));

  const dialog = await screen.findByRole('alertdialog');

  await f.user.click(within(dialog).getByRole('button', { name: 'Merge' }));
  await waitFor(() => expect(f.invalidated()).toBe(true));
  expect(f.writes).toEqual(['/api/github/pulls/fixture/ready/1/merge']);
});

// Below it in the stack: #9, open, on main.
const stacked = (status: GithubMergeStatus) => {
  const data = detail();

  data.pull.draft = false;
  data.pull.base = 'stack-9';
  data.merge.status = 'clean';
  data.stack = {
    number: 4,
    base: 'main',
    pulls: [
      {
        number: 8,
        title: 'Merged',
        branch: 'stack-8',
        state: 'merged',
        draft: false,
        position: 1,
        status: 'conflicting',
        stage: 'merged',
        statusLabel: 'Merged',
      },
      {
        number: 9,
        title: 'Below',
        branch: 'stack-9',
        state: 'open',
        draft: false,
        position: 2,
        status,
        stage: 'review',
        statusLabel: 'Open',
      },
      {
        number: 1,
        title: 'Ready fixture',
        branch: 'ready',
        state: 'open',
        draft: false,
        position: 3,
        status: 'clean',
        stage: 'review',
        statusLabel: 'Open',
      },
    ],
  };

  return data;
};

it('a stack waits on the open pull requests below, not the merged ones', async () => {
  const f = await openPull(stacked('blocked'));

  const button = within(f.aside()).getByRole<HTMLButtonElement>('button', {
    name: 'Merge 2 pull requests',
  });

  expect(button.disabled).toBe(true);
  expect(f.aside().textContent).toContain('#9 is waiting on required reviews or checks.');
});

it('merges the stack from this one down, into the stack base', async () => {
  const f = await openPull(stacked('clean'));

  await f.user.click(screen.getByRole('button', { name: 'Merge 2 pull requests' }));

  const dialog = await screen.findByRole('alertdialog', {
    name: 'Squash and merge 2 pull requests into main?',
  });

  expect(
    within(dialog)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['#9 Below', '#1 Ready fixture']);

  await f.user.click(within(dialog).getByRole('button', { name: 'Merge' }));
  await waitFor(() => expect(f.writes).toEqual(['/api/github/pulls/fixture/ready/1/merge']));
});

it('closes at once, stopping the merge, and a refusal opens it again', async () => {
  const data = detail();

  data.pull.draft = false;
  data.merge.status = 'clean';

  const f = await openPull(data);

  f.queryClient.setQueryData(pullHistoryOptions('closed').queryKey, {
    login: 'fixture',
    authored: [],
    reviewing: [],
  });

  await f.choose(OPEN, 'Close pull request');
  expect(f.status(CLOSED)).not.toBeNull();
  expect(f.merge()).toBeNull();
  expect(f.aside().textContent).toContain('Closed without merging');

  await f.answer('fail');
  await refused("Couldn't close #1", 'Fixture GitHub refusal');
  expect(f.status(OPEN)).not.toBeNull();
  expect(f.merge()?.disabled).toBe(false);

  await f.choose(OPEN, 'Close pull request');
  await f.answer();
  await waitFor(() => expect(f.data.pull.state).toBe('closed'));
  await waitFor(() => expect(f.invalidated()).toBe(true));
  expect(f.queryClient.getQueryState(pullHistoryOptions('closed').queryKey)?.isInvalidated).toBe(
    true,
  );
  expect(f.writes.map((path) => path.split('/').at(-1))).toEqual(['close', 'close']);
});

it('reopens a closed draft as a draft, and marking it ready waits for the reopen', async () => {
  const data = detail();

  data.pull.state = 'closed';

  const f = await openPull(data);

  await f.choose(CLOSED, 'Reopen pull request');
  expect(f.status(DRAFT)).not.toBeNull();
  expect(f.sidebar()).not.toBeNull();

  // GitHub refuses to mark a closed pull ready, so the second change waits for the first.
  await f.choose(DRAFT, 'Mark ready for review');
  expect(f.status(OPEN)).not.toBeNull();
  expect(f.writes.map((path) => path.split('/').at(-1))).toEqual(['reopen']);

  await f.answer();
  await f.answer();
  await waitFor(() => expect(f.data.pull.draft).toBe(false));
  expect(f.data.pull.state).toBe('open');
  expect(f.writes.map((path) => path.split('/').at(-1))).toEqual(['reopen', 'ready']);
});

it('unavailable pull states remain non-interactive and never write', async () => {
  for (const state of ['merged', 'readonly'] as const) {
    const data = detail();

    if (state === 'merged') data.pull.state = state;

    if (state === 'readonly') data.editable = false;

    const f = await openPull(data);

    expect(f.status(DRAFT)).toBeNull();
    expect(f.aside().textContent).not.toContain('Mark ready for review');
    expect(f.writes).toHaveLength(0);
    f.unmount();
  }
});
