import { expect, it } from 'bun:test';

import {
  DEFAULT_WORKFLOW,
  RESEARCH_ONLY_WORKFLOW,
  workflowLookup,
} from '@visor/shared/workflow/workflow-config';
import type { WorkflowConfig, WorkflowStage } from '@visor/shared/workflow/workflow-config';

import { allowedAsk } from './allowed';
import type { TicketGrant } from './grants';
import { TicketAskSchema } from './ticket-asks';
import type { TicketAsk } from './ticket-asks';

const VM = '/work/shop';
const KEY = 'PROJ-1';
const TASK = 'task-00000000-0000-4000-8000-000000000001';
const REPOSITORY = 'github.com/acme/shop';
const PULL = 'https://github.com/acme/shop/pull/7';
const COMMIT = 'a'.repeat(40);

const GRANT: TicketGrant = {
  vm: VM,
  project: VM,
  repository: REPOSITORY,
  mode: 'auto',
  branches: [],
};

const CART = { name: 'PROJ-1-cart', tip: COMMIT };

const UP = { branches: [{ ...CART, pull: PULL }] };

const publish = {
  action: 'publish',
  key: KEY,
  repository: REPOSITORY,
  branch: 'PROJ-1-cart',
  commit: COMMIT,
  title: 'The cart remembers',
  body: '',
} as const;

const pull = { action: 'pull', key: KEY, pull: PULL } as const;
const log = { ...pull, action: 'log', run: 1, job: 2 } as const;
const issue = { action: 'issue', key: KEY, issue: KEY } as const;
const move = { action: 'move', key: KEY, issue: KEY, to: 'In Review' } as const;

type World = {
  grant?: Partial<TicketGrant>;
  others?: Record<string, TicketGrant>;
  workflow?: WorkflowConfig;
  vm?: string;
};

const refusal = (
  ask: TicketAsk,
  { grant = {}, others = {}, workflow = DEFAULT_WORKFLOW, vm = VM }: World = {},
) => {
  const allowed = allowedAsk(vm, ask, {
    grants: { ...others, [KEY]: { ...GRANT, ...grant } },
    workflow: workflowLookup({ workflow }),
    defaultBranch: 'trunk',
  });

  return 'refused' in allowed ? allowed.refused : undefined;
};

const changed = (id: string, change: Partial<WorkflowStage>): WorkflowConfig => ({
  ...DEFAULT_WORKFLOW,
  stages: DEFAULT_WORKFLOW.stages.map((stage) =>
    stage.id === id ? { ...stage, ...change } : stage,
  ),
});

const EVERY = [publish, pull, log, issue, move];

it('allows everything for its own ticket once a pull request is up', () => {
  for (const ask of EVERY) expect(refusal(ask, { grant: UP })).toBeUndefined();
});

it('refuses a ticket that this VM wasn’t given, or that isn’t there any more', () => {
  const elsewhere = { 'PROJ-2': { ...GRANT, vm: '/work/other', ...UP } };

  for (const ask of EVERY) {
    const grants = { grant: UP, others: elsewhere };

    expect(refusal({ ...ask, key: 'PROJ-2' }, grants)).toContain('isn’t a ticket');
    expect(refusal({ ...ask, key: 'PROJ-3' }, grants)).toContain('isn’t a ticket');
    expect(refusal(ask, { ...grants, vm: '/work/other' })).toContain('isn’t a ticket');
    expect(refusal(ask, { ...grants, vm: `${VM}/` })).toContain('isn’t a ticket');
    expect(refusal({ ...ask, key: 'constructor' })).toContain('isn’t a ticket');
    expect(refusal({ ...ask, key: '__proto__' })).toContain('isn’t a ticket');
    expect(allowedAsk(VM, ask, { grants: {}, workflow: () => DEFAULT_WORKFLOW })).toHaveProperty(
      'refused',
    );
  }
});

it('publishes a fix for pull request feedback only once the owner has replied', () => {
  const pushHold = { pull: PULL, since: '2026-12-28T10:00:00.000Z' };
  const grant = { ...UP, pushHold };

  expect(refusal(publish, { grant })).toContain('waits for the owner to review this fix');

  for (const ask of [pull, log, issue]) expect(refusal(ask, { grant })).toBeUndefined();
});

it('publishes in manual mode only once the owner approved the stage that does', () => {
  const approved = (stage?: string, mode: 'manual' | 'auto' = 'manual') =>
    refusal(publish, { grant: { mode, ...(stage ? { approved: stage } : {}) } });

  expect(approved()).toContain('approve Publish');

  for (const stage of ['research', 'review', 'gone', '', 'Publish']) {
    expect(approved(stage)).toContain('approve Publish');
  }

  expect(approved('publish')).toBeUndefined();
  expect(approved('babysit')).toBeUndefined();
  expect(approved(undefined, 'auto')).toBeUndefined();
});

it('waits for an approval that the stage needs in Auto too', () => {
  const workflow = changed('publish', { requiresApproval: true });

  expect(refusal(publish, { workflow })).toContain('approve Publish');
  expect(refusal(publish, { workflow, grant: { approved: 'publish' } })).toBeUndefined();
});

it('waits in Auto for an earlier stage that needs an approval', () => {
  const workflow = changed('implement', { requiresApproval: true });

  expect(refusal(publish, { workflow })).toContain('approve Implement');
  expect(refusal(publish, { workflow, grant: { approved: 'research' } })).toContain('Implement');
  expect(refusal(publish, { workflow, grant: { approved: 'implement' } })).toBeUndefined();
});

it('goes by the last stage that can change files when none opens a pull request', () => {
  const stages = DEFAULT_WORKFLOW.stages.filter(({ id }) => ['research', 'implement'].includes(id));
  const workflow = { ...DEFAULT_WORKFLOW, stages };
  const manual = { mode: 'manual' as const };

  expect(refusal(publish, { workflow })).toBeUndefined();
  expect(refusal(publish, { workflow, grant: manual })).toContain('approve Implement');
  expect(
    refusal(publish, { workflow, grant: { ...manual, approved: 'implement' } }),
  ).toBeUndefined();
  expect(refusal(publish, { workflow: { ...workflow, ...RESEARCH_ONLY_WORKFLOW } })).toContain(
    'No stage',
  );
});

it('publishes only to the repository of the ticket’s project', () => {
  for (const repository of [
    'github.com/acme/other',
    'github.com/acme/shop/',
    'evil.test/acme/shop',
  ]) {
    expect(refusal({ ...publish, repository })).toContain('isn’t the repository');
  }

  expect(refusal(publish, { grant: { repository: undefined } })).toContain('isn’t the repository');
});

it('publishes only branches of the ticket', () => {
  const named = (branch: string, world?: World) => refusal({ ...publish, branch }, world);

  expect(named(CART.name, { grant: UP })).toBeUndefined();
  expect(named('PROJ-1-other', { grant: UP })).toBeUndefined();
  expect(named('PROJ-1-Cart', { grant: UP })).toContain('too close');
  expect(named('main', { grant: UP })).toContain('default branch');

  expect(named('PROJ-1')).toBeUndefined();

  for (const branch of ['PROJ-2-cart', 'PROJ-10-cart', 'proj-1-cart', 'cart']) {
    expect(named(branch)).toContain('starts with PROJ-1');
  }

  for (const branch of ['main', 'Main', 'master', 'trunk', 'TRUNK']) {
    expect(named(branch)).toContain('default branch');
  }

  const taken = { ...GRANT, vm: '/work/other', branches: [{ ...CART, name: 'PROJ-1-Cart' }] };

  expect(named(CART.name, { others: { [TASK]: taken } })).toContain('too close');
});

it('stacks a branch only on the default one or another of the ticket', () => {
  const next = { ...publish, branch: 'PROJ-1-next' };

  for (const base of ['trunk', CART.name]) {
    expect(refusal({ ...next, base }, { grant: UP })).toBeUndefined();
  }

  for (const base of ['PROJ-1-next', 'PROJ-1-gone', 'PROJ-2-cart']) {
    expect(refusal({ ...next, base }, { grant: UP })).toContain('isn’t the default branch');
  }
});

it('stops adding branches at the most a ticket can have', () => {
  const branches = Array.from({ length: 20 }, (_, at) => ({ name: `PROJ-1-${at}`, tip: COMMIT }));

  expect(refusal(publish, { grant: { branches: branches.slice(1) } })).toBeUndefined();
  expect(refusal(publish, { grant: { branches } })).toContain('the most it can');
  expect(refusal({ ...publish, branch: 'PROJ-1-3' }, { grant: { branches } })).toBeUndefined();
});

it('lets a task without a Jira key name its branch, though not the default one', () => {
  const others = { [TASK]: GRANT };

  expect(refusal({ ...publish, key: TASK, branch: 'cart' }, { others })).toBeUndefined();
  expect(refusal({ ...publish, key: TASK, branch: 'trunk' }, { others })).toContain('default');
});

it('reads only its own pull request', () => {
  const grant = UP;

  for (const other of [`${PULL}1`, 'https://github.com/acme/other/pull/7']) {
    expect(refusal({ ...pull, pull: other }, { grant })).toContain('isn’t this ticket’s pull');
    expect(refusal({ ...log, pull: other }, { grant })).toContain('isn’t this ticket’s pull');
  }

  expect(refusal(pull)).toContain('isn’t this ticket’s pull');
});

it('reads and moves only its own Jira issue', () => {
  const grant = UP;

  for (const ask of [issue, move]) {
    expect(refusal({ ...ask, issue: 'PROJ-2' }, { grant })).toContain('Jira issue');
    expect(
      refusal({ ...ask, key: TASK, issue: TASK }, { others: { [TASK]: { ...GRANT, ...grant } } }),
    ).toContain('Jira issue');
  }
});

it('moves its issue when the workflow does, to a status the owner allows', () => {
  const grant = UP;
  const manual = { ...grant, mode: 'manual' as const };
  const workflow = { ...DEFAULT_WORKFLOW, jira: { moveTo: ['in review'] } };
  const never = changed('babysit', { movesJira: false });

  expect(refusal(move)).toContain('once the pull request is up');
  expect(refusal(move, { grant: manual })).toContain('approve Publish');
  expect(refusal(move, { grant: { ...manual, approved: 'publish' } })).toBeUndefined();
  expect(refusal(move, { grant, workflow })).toBeUndefined();
  expect(refusal({ ...move, to: 'Done' }, { grant, workflow })).toContain('in review');
  expect(
    refusal(move, {
      grant,
      workflow: {
        ...never,
        stages: never.stages.map((stage) => ({ ...stage, movesJira: false })),
      },
    }),
  ).toBe('Agents never change Jira.');
});

it('takes no odd names, long texts or other actions', () => {
  const isAsk = (ask: object) => TicketAskSchema.safeParse(ask).success;

  for (const ask of EVERY) expect(isAsk(ask)).toBe(true);

  for (const branch of [
    '',
    '--force',
    'a b',
    'a..b',
    'a.lock',
    'a.',
    'a/b',
    'a:refs/heads/main',
    '+main',
    'HEAD',
    '$(id)',
    'a\nb',
    'b'.repeat(121),
  ]) {
    expect(isAsk({ ...publish, branch })).toBe(false);
  }

  for (const key of ['', 'proj-1', '../PROJ-1', '__proto__', `A${'1'.repeat(100)}-1`]) {
    expect(isAsk({ ...issue, key })).toBe(false);
  }

  for (const other of [`${PULL}?x`, `${PULL}\n`, 'http://github.com/a/b/pull/1', '--web']) {
    expect(isAsk({ ...pull, pull: other })).toBe(false);
  }

  expect(isAsk({ ...publish, commit: 'main' })).toBe(false);
  expect(isAsk({ ...publish, title: 'a'.repeat(257) })).toBe(false);
  expect(isAsk({ ...publish, body: 'a'.repeat(65_537) })).toBe(false);
  expect(isAsk({ ...log, job: '2; id' })).toBe(false);
  expect(isAsk({ ...issue, action: 'comment' })).toBe(false);
});
