import { describe, expect, test } from 'bun:test';

import type { GithubPull } from './github';
import type { JiraBoard, JiraIssue } from './jira-panel';
import { DELIVERY_BOARD } from './jira-panel.fixture';
import { needsYouItems, pullStanding } from './needs-you';

const pull = (fields: Partial<GithubPull> = {}): GithubPull => ({
  repository: 'example/storefront',
  number: 1,
  title: 'PROJ-1: A change',
  url: 'https://github.com/example/storefront/pull/1',
  author: 'chell',
  draft: false,
  state: 'open',
  branch: 'PROJ-1-change',
  base: 'main',
  additions: 1,
  deletions: 1,
  review: 'approved',
  mergeable: 'mergeable',
  checks: 'passed',
  labels: [],
  updatedAt: '2026-11-01T12:00:00.000Z',
  stage: 'approved',
  statusLabel: 'Approved',
  ...fields,
});

// A review request on a PR that still needs an approval.
const requested = (fields: Partial<GithubPull> = {}) => pull({ review: 'required', ...fields });

const issue = (fields: Partial<JiraIssue> = {}): JiraIssue => ({
  key: 'PROJ-1',
  summary: 'Ship the change',
  status: 'QA Passed',
  statusCategory: 'indeterminate',
  type: 'Story',
  priority: 'Medium',
  updated: '2026-11-01T12:00:00.000Z',
  mine: true,
  ...fields,
});

const items = (
  issues: JiraIssue[] | undefined,
  authored: GithubPull[] | undefined,
  reviewing: GithubPull[] = [],
  shown: string[] = [],
) =>
  needsYouItems({
    issues,
    pulls: authored && { login: 'chell', authored, reviewing },
    board: DELIVERY_BOARD,
    shown: new Set(shown),
  });

const only = (...args: Parameters<typeof items>) => {
  const [item, ...rest] = items(...args);

  expect(rest).toEqual([]);

  return item;
};

describe('QA Passed and assigned back', () => {
  test('is ready to merge only when every linked PR is approved, passing and mergeable', () => {
    expect(only([issue()], [pull(), pull({ number: 2 })])).toEqual({
      id: 'jira:PROJ-1:ready-to-merge',
      kind: 'jira',
      state: 'ready-to-merge',
      key: 'PROJ-1',
      label: 'PROJ-1',
      title: 'Ship the change',
      action: 'Merge PRs',
      reason: 'QA passed · storefront#1 and storefront#2 approved and passing',
      target: { kind: 'jira', key: 'PROJ-1' },
      pulls: ['example/storefront#1', 'example/storefront#2'],
      version: 'ready-to-merge Merge PRs example/storefront#1 example/storefront#2',
    });
  });

  test('says which PRs block the merge and why', () => {
    const blocked = only(
      [issue()],
      [
        pull({ checks: 'failed' }),
        pull({ number: 2, mergeable: 'conflicting' }),
        pull({ number: 3, review: 'required' }),
        pull({ number: 4, review: 'changes' }),
        pull({ number: 5, draft: true }),
      ],
    );

    expect(blocked?.id).toBe('jira:PROJ-1:merge-blocked');
    expect(blocked?.action).toBe('Unblock merge');
    expect(blocked?.reason).toBe(
      'QA passed · merge blocked: storefront#5 still in draft, checks failing on storefront#1, conflicts on storefront#2, changes requested on storefront#4, no approval on storefront#3',
    );
  });

  // The handoff always needs the owner, so it shows, but never claims ready on missing or unsettled
  // evidence: GitHub not read yet, no open PR, checks still running or a merge state not computed.
  test('shows without a ready claim while PR evidence is missing or unsettled', () => {
    const reasons = [
      items([issue()], undefined),
      items([issue()], []),
      items([issue()], [pull({ checks: 'running' }), pull({ number: 2, mergeable: 'unknown' })]),
      items([issue()], [pull({ checks: 'none' })]),
    ].map((list) => list.map(({ id, action, reason }) => [id, action, reason]));

    expect(reasons).toEqual([
      [['jira:PROJ-1:qa-passed', 'Check PRs', 'QA passed · checking PRs']],
      [['jira:PROJ-1:qa-passed', 'Check PRs', 'QA passed · no open PR found']],
      [
        [
          'jira:PROJ-1:qa-passed',
          'Check PRs',
          'QA passed · waiting for checks on storefront#1, checking storefront#2 for conflicts',
        ],
      ],
      [['jira:PROJ-1:qa-passed', 'Check PRs', 'QA passed · waiting for checks on storefront#1']],
    ]);
  });

  test('needs both the status and the assignment', () => {
    expect(items([issue({ mine: false })], [pull()])).toEqual([]);
    expect(items([issue({ status: 'In QA' })], [pull()])).toEqual([]);
  });
});

describe('a configured board', () => {
  const board: JiraBoard = {
    name: 'TEST Sprint board',
    projectKeys: ['TEST'],
    columns: [
      { name: 'To Do', statuses: [{ id: '1', name: 'To Do' }] },
      { name: 'In Progress', statuses: [{ id: '2', name: 'In Progress' }] },
      { name: 'Review', statuses: [{ id: '3', name: 'In Review' }] },
      {
        name: 'QA',
        statuses: [
          { id: '4', name: 'Ready for QA' },
          { id: '5', name: 'QA Approved' },
        ],
      },
      { name: 'Done', statuses: [{ id: '6', name: 'Done' }] },
    ],
    stages: { 1: 'new', 2: 'building', 3: 'review', 4: 'testing', 5: 'approved', 6: 'done' },
  };

  const chamber = (status: string) => issue({ key: 'TEST-412', status });
  const linked = pull({ title: 'Retry webhooks', branch: 'TEST-412-retry-webhooks' });

  const run = (issues: JiraIssue[]) =>
    needsYouItems({
      issues,
      pulls: { login: 'chell', authored: [linked], reviewing: [] },
      board,
      shown: new Set(),
    });

  test('names tickets by its projects and hands off by lane stage', () => {
    expect(run([chamber('In Review')])).toMatchObject([
      {
        id: 'jira:TEST-412:ready-for-qa',
        action: 'Move to Ready for QA',
        reason: 'In Review · storefront#1 approved',
        pulls: ['example/storefront#1'],
      },
    ]);
    expect(run([chamber('QA Approved')])).toMatchObject([
      {
        id: 'jira:TEST-412:ready-to-merge',
        reason: 'QA passed · storefront#1 approved and passing',
      },
    ]);
  });

  test("leaves another board's lanes and keys alone", () => {
    expect(run([chamber('QA Passed')])).toEqual([]);
    expect(needsYouItems({ issues: [issue()], pulls: undefined, board, shown: new Set() })).toEqual(
      [],
    );
  });
});

describe('Jira handoffs before QA', () => {
  test('review feedback on any linked PR comes first, whatever the status', () => {
    expect(
      only([issue({ status: 'In Progress' })], [pull(), pull({ number: 2, review: 'changes' })]),
    ).toMatchObject({
      id: 'jira:PROJ-1:feedback',
      action: 'Address review feedback',
      reason: 'Changes requested on storefront#2',
    });
  });

  test('is ready for QA in In Review once every linked PR is approved and none is a draft', () => {
    const reviewing = issue({ status: 'In Review' });

    expect(only([reviewing], [pull({ checks: 'running' })])).toMatchObject({
      id: 'jira:PROJ-1:ready-for-qa',
      action: 'Move to In QA',
      reason: 'In Review · storefront#1 approved',
    });
    expect(items([reviewing], [pull(), pull({ number: 2, review: 'required' })])).toEqual([]);
    expect(items([reviewing], [pull({ draft: true })])).toEqual([]);
    expect(items([reviewing], [])).toEqual([]);
    expect(items([reviewing], undefined)).toEqual([]);
  });

  // GitHub answers UNKNOWN until it has worked out a PR's conflicts, often after its base moves.
  test('in In Review, a PR that conflicts or fails asks for the fix instead of QA', () => {
    const reviewing = issue({ status: 'In Review' });

    expect(only([reviewing], [pull({ mergeable: 'unknown' })])).toMatchObject({
      id: 'jira:PROJ-1:ready-for-qa',
      action: 'Move to In QA',
    });
    expect(only([reviewing], [pull({ mergeable: 'conflicting' })])).toMatchObject({
      id: 'pull:PROJ-1:failing',
      kind: 'pull',
      state: 'failing',
      action: 'Resolve conflicts',
      reason: 'Conflicts on storefront#1',
      target: { kind: 'pull', repository: 'example/storefront', number: 1 },
      pulls: ['example/storefront#1'],
    });
    expect(only([reviewing], [pull(), pull({ number: 2, checks: 'failed' })])).toMatchObject({
      id: 'pull:PROJ-1:failing',
      action: 'Fix checks',
    });
  });

  test('assignment alone and other statuses need nothing, nor does done work', () => {
    for (const status of ['To Do', 'In Progress', 'In QA', 'Ready to Release'])
      expect(items([issue({ status })], [pull()])).toEqual([]);

    expect(items([issue({ statusCategory: 'done' })], [pull()])).toEqual([]);
    expect(items(undefined, undefined)).toEqual([]);
  });

  test('a stack counts its unnamed parts but leaves parts named for another ticket alone', () => {
    const stack = (number: number, position: number) => ({ number, position, size: 3 });

    const parts = [
      pull({ stack: stack(10, 1) }),
      pull({ number: 2, branch: 'part-two', title: 'Part two', stack: stack(10, 2) }),
      pull({ number: 3, branch: 'PROJ-2-three', title: 'PROJ-2: Three', stack: stack(10, 3) }),
      pull({ number: 4, branch: 'elsewhere', title: 'Unrelated', review: 'changes' }),
    ];

    const ticket = (list: GithubPull[]) =>
      items([issue({ status: 'In Review' })], list).filter((item) => item.key === 'PROJ-1');

    expect(ticket(parts).map((item) => item.reason)).toEqual([
      'In Review · storefront#1 and storefront#2 approved',
    ]);
    expect(
      ticket(parts.map((part) => (part.number === 2 ? { ...part, review: 'required' } : part))),
    ).toEqual([]);
  });
});

describe("the owner's own PRs", () => {
  const own = (number: number, fields: Partial<GithubPull> = {}) =>
    pull({ number, branch: `change-${number}`, title: `Change ${number}`, ...fields });

  test('ask to fix what fails, answer feedback or merge, and leave waiting work and drafts alone', () => {
    const rows = items(
      [],
      [
        own(1, { review: 'changes' }),
        own(2, { checks: 'failed' }),
        own(3, { mergeable: 'conflicting' }),
        own(4),
        own(5, { review: 'required' }),
        own(6, { checks: 'running' }),
        own(7, { draft: true, checks: 'failed' }),
      ],
    );

    expect(
      rows.map(({ id, kind, label, action, reason }) => [id, kind, label, action, reason]),
    ).toEqual([
      [
        'pull:example/storefront#4:ready-to-merge',
        'pull',
        'storefront#4',
        'Merge PR',
        'storefront#4 approved and passing',
      ],
      [
        'pull:example/storefront#2:failing',
        'pull',
        'storefront#2',
        'Fix checks',
        'Checks failing on storefront#2',
      ],
      [
        'pull:example/storefront#3:failing',
        'pull',
        'storefront#3',
        'Resolve conflicts',
        'Conflicts on storefront#3',
      ],
      [
        'pull:example/storefront#1:feedback',
        'pull',
        'storefront#1',
        'Address review feedback',
        'Changes requested on storefront#1',
      ],
    ]);
    expect(rows[0]?.target).toEqual({ kind: 'pull', repository: 'example/storefront', number: 4 });
  });

  // A ticket's PRs merge when its board says so: without Jira they can, and before the board is
  // read or while the ticket is still in In QA, they can't. Failing checks show either way.
  test("share their ticket's row, and leave merging to the board", () => {
    expect(only([], [pull()])).toMatchObject({
      id: 'pull:PROJ-1:ready-to-merge',
      key: 'PROJ-1',
      label: 'PROJ-1',
      action: 'Merge PR',
    });
    expect(items(undefined, [pull()])).toEqual([]);
    expect(items([issue({ status: 'In QA', mine: false })], [pull()])).toEqual([]);
    expect(only([issue({ status: 'In QA' })], [pull({ checks: 'failed' })])).toMatchObject({
      id: 'pull:PROJ-1:failing',
      action: 'Fix checks',
      reason: 'Checks failing on storefront#1',
    });
    expect(
      only([], [pull({ checks: 'failed' }), pull({ number: 2, review: 'changes' })]),
    ).toMatchObject({
      id: 'pull:PROJ-1:failing',
      reason: 'Checks failing on storefront#1, changes requested on storefront#2',
    });
  });

  test('add what fails to a handoff that leaves it out, and take review requests too', () => {
    expect(
      only(
        [issue({ status: 'In QA' })],
        [pull({ checks: 'failed' }), pull({ number: 2, review: 'changes' })],
      ),
    ).toMatchObject({
      id: 'jira:PROJ-1:feedback:failing',
      reason: 'Changes requested on storefront#2 · checks failing on storefront#1',
    });
    expect(
      only([], [pull({ checks: 'failed' })], [requested({ number: 7, author: 'alice' })]),
    ).toMatchObject({
      id: 'pull:PROJ-1:failing:review',
      reason: 'Checks failing on storefront#1 · review requested by alice on storefront#7',
    });
  });
});

describe('review requests', () => {
  test('ask for a review of each open, ready PR, naming its author and repository', () => {
    expect(
      only(
        [],
        [],
        [requested({ number: 7, author: 'alice', branch: 'fix', title: 'Fix a thing' })],
      ),
    ).toEqual({
      id: 'review:example/storefront#7',
      kind: 'review',
      state: 'review',
      key: undefined,
      label: 'storefront#7',
      title: 'Fix a thing',
      action: 'Review PR',
      reason: 'Requested by alice on storefront#7',
      target: { kind: 'pull', repository: 'example/storefront', number: 7 },
      pulls: ['example/storefront#7'],
      version: 'review Review PR example/storefront#7',
    });
    expect(items([], [], [requested({ draft: true }), requested({ state: 'merged' })])).toEqual([]);
    // The PR's one required approval came from someone else.
    expect(items([], [], [requested({ review: 'approved' })])).toEqual([]);
  });

  test("group by ticket, and join a ticket's handoff instead of adding a row", () => {
    const asked = [
      requested({ number: 7, author: 'alice', repository: 'example/api' }),
      requested({ number: 8, author: 'bob' }),
    ];

    expect(only([], [], asked)).toMatchObject({
      id: 'review:PROJ-1',
      key: 'PROJ-1',
      label: 'PROJ-1',
      action: 'Review 2 PRs',
      reason: 'Requested by alice and bob on api#7 and storefront#8',
      target: { kind: 'pull', repository: 'example/api', number: 7 },
    });
    expect(only([issue()], [pull()], asked)).toMatchObject({
      id: 'jira:PROJ-1:ready-to-merge:review',
      kind: 'jira',
      reason:
        'QA passed · storefront#1 approved and passing · review requested by alice and bob on api#7 and storefront#8',
    });
  });

  test('name every PR a row speaks for, including ones that joined it', () => {
    const pulls = (...args: Parameters<typeof items>) => items(...args).map((item) => item.pulls);

    // A handoff covers its ticket's PRs, and review requests folded into it.
    expect(
      pulls(
        [issue()],
        [pull(), pull({ number: 2, branch: 'other', title: 'Other change', draft: true })],
        [requested({ number: 7, repository: 'example/api' })],
      ),
    ).toEqual([['example/storefront#1', 'example/api#7']]);
    // An own PR that fails joins the ticket's feedback row, which still covers both.
    expect(
      pulls(
        [issue({ status: 'In QA' })],
        [pull({ review: 'changes' }), pull({ number: 2, checks: 'failed' })],
      ),
    ).toEqual([['example/storefront#1', 'example/storefront#2']]);
    // Before the board is read, a QA handoff names no PRs; rows for PRs and reviews name theirs.
    expect(pulls([issue()], undefined)).toEqual([[]]);
    expect(
      pulls([], [pull({ checks: 'failed' })], [requested({ number: 9, branch: 'x', title: 'X' })]),
    ).toEqual([['example/storefront#1'], ['example/storefront#9']]);
  });

  test("leave a ticket to the agent's row that already shows it", () => {
    expect(
      items([issue()], [pull()], [requested({ number: 7, author: 'alice' })], ['PROJ-1']),
    ).toEqual([]);
  });
});

test('orders rows closest to done first, then reviews, each longest waiting first', () => {
  const at = (day: number) => `2026-11-0${day}T12:00:00.000Z`;

  const own = (number: number, fields: Partial<GithubPull>) =>
    pull({ number, branch: `change-${number}`, title: `Change ${number}`, ...fields });

  const ids = items(
    [
      issue({ key: 'PROJ-1', status: 'In Review', updated: at(1) }),
      issue({ key: 'PROJ-2', status: 'In Progress', updated: at(2) }),
      issue({ key: 'PROJ-3', updated: at(3) }),
      issue({ key: 'PROJ-4', updated: at(4) }),
      issue({ key: 'PROJ-5', updated: at(5) }),
      issue({ key: 'PROJ-6', updated: at(2) }),
    ],
    [
      pull({ number: 1, branch: 'PROJ-1' }),
      pull({ number: 2, branch: 'PROJ-2', review: 'changes' }),
      pull({ number: 3, branch: 'PROJ-3', checks: 'running' }),
      pull({ number: 4, branch: 'PROJ-4', checks: 'failed' }),
      pull({ number: 5, branch: 'PROJ-5' }),
      pull({ number: 6, branch: 'PROJ-6' }),
      own(20, { updatedAt: at(7) }),
      own(21, { checks: 'failed', updatedAt: at(1) }),
      own(22, { review: 'changes', updatedAt: at(3) }),
      own(23, { review: 'required' }),
    ],
    [
      requested({ number: 9, branch: 'newer', title: 'Newer', updatedAt: at(9) }),
      requested({ number: 8, branch: 'older', title: 'Older', updatedAt: at(8) }),
    ],
  ).map((item) => item.id);

  expect(ids).toEqual([
    'jira:PROJ-6:ready-to-merge',
    'jira:PROJ-5:ready-to-merge',
    'pull:example/storefront#20:ready-to-merge',
    'jira:PROJ-4:merge-blocked',
    'pull:example/storefront#21:failing',
    'jira:PROJ-3:qa-passed',
    'jira:PROJ-2:feedback',
    'pull:example/storefront#22:feedback',
    'jira:PROJ-1:ready-for-qa',
    'review:example/storefront#8',
    'review:example/storefront#9',
  ]);
});

test('an unknown merge state never counts as clean, and a conflict it resolves to shows', () => {
  const own = { branch: 'change', title: 'A change' };

  expect(items([], [pull({ ...own, mergeable: 'unknown' })])).toEqual([]);
  expect(only([], [pull({ ...own, mergeable: 'conflicting' })])).toMatchObject({
    id: 'pull:example/storefront#1:failing',
    action: 'Resolve conflicts',
  });
});

test('a PR stands as changes requested, failing, ready, waiting, draft or closed', () => {
  expect(
    [
      pull({ review: 'changes', checks: 'failed' }),
      pull({ checks: 'failed' }),
      pull({ mergeable: 'conflicting' }),
      pull(),
      pull({ review: 'required' }),
      pull({ review: 'none' }),
      pull({ checks: 'running' }),
      pull({ mergeable: 'unknown' }),
      pull({ draft: true, review: 'changes' }),
      pull({ state: 'merged' }),
    ].map(pullStanding),
  ).toEqual([
    'changes',
    'failing',
    'failing',
    'ready',
    'waiting',
    'waiting',
    'waiting',
    'waiting',
    'draft',
    'closed',
  ]);
});
