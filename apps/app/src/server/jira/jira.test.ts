import { afterEach, describe, expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  createRegistry,
  defineExtension,
  Harness,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import { DEFAULT_JIRA_BOARD, type JiraBoard, jiraInProgressJql } from '@visor/shared/jira-panel';
import type { CreateTicket } from '@visor/shared/types';
import { eventually } from '@visor/testing/eventually.fixture';

import { BoardDoc } from '@/server/workflow/documents';

import {
  createInProgressReader,
  createJiraWatcher,
  jiraArgs,
  JiraDoc,
  moveJiraWatch,
  parseJiraIssues,
} from './jira';

const harnesses: Harness[] = [];

afterEach(async () => {
  for (const harness of harnesses.splice(0)) await harness.close(BACKGROUND_CONTEXT);
});

const issue = (number: number): CreateTicket => ({
  key: `PROJ-${number}`,
  summary: 'Local fixture',
  description: 'No Jira access',
});

const open = async (
  read: (signal: AbortSignal) => Promise<CreateTicket[]>,
  intake: (ticket: CreateTicket) => Promise<unknown>,
  baseline = false,
) => {
  const watcher = createJiraWatcher(25, intake, read);
  const registry = createRegistry();

  registry.install(defineExtension({ name: 'jira-test', tasks: [watcher] }));

  const harness = await Harness.open(
    new MemoryStorage(),
    { registry, models: createModels() },
    BACKGROUND_CONTEXT,
  );

  harnesses.push(harness);

  const root = await harness.root(BACKGROUND_CONTEXT, {
    init: async (tx, id) => {
      (await tx.doc(JiraDoc, id)).baseline = baseline;
    },
  });

  await root.commit(
    (tx) => tx.createTask(watcher, {}, { ownership: { kind: 'conversation' }, background: true }),
    BACKGROUND_CONTEXT,
  );
  harness.resume();

  return () => harness.snapshot(JiraDoc, root.id, BACKGROUND_CONTEXT);
};

describe('read-only Jira intake', () => {
  it('establishes a baseline, then admits only newly matching tickets', async () => {
    let current = [issue(1)];
    const admitted: string[] = [];

    const watch = await open(
      async () => current,
      async (ticket) => {
        admitted.push(ticket.key);
      },
    );

    await eventually(async () => (await watch())?.baseline === true);
    expect(admitted).toEqual([]);
    expect((await watch())?.candidates).toEqual([{ key: 'PROJ-1', summary: 'Local fixture' }]);
    current = [issue(1), issue(2)];
    await eventually(async () => (await watch())?.seen.includes('PROJ-2') === true);
    expect(admitted).toEqual(['PROJ-2']);
  });

  it('starts a plain issue on its own but leaves sub-tasks and epics to start by hand', async () => {
    const raw = (key: string, issuetype: object) => ({
      key,
      fields: { summary: 'Local fixture', description: 'No Jira access', issuetype },
    });

    const issues = JSON.stringify([
      raw('PROJ-1', { name: 'Task', subtask: false, hierarchyLevel: 0 }),
      raw('PROJ-2', { name: 'Slice', subtask: true, hierarchyLevel: -1 }),
      raw('PROJ-3', { name: 'Theme', subtask: false, hierarchyLevel: 1 }),
      raw('PROJ-4', { name: 'Epic', subtask: false }),
      raw('PROJ-5', { name: 'Story', subtask: false }),
    ]);

    const admitted: string[] = [];

    const watch = await open(
      async () => parseJiraIssues(issues),
      async (ticket) => {
        admitted.push(ticket.key);
      },
      true,
    );

    await eventually(async () => (await watch())?.seen.length === 5);
    expect(admitted).toEqual(['PROJ-1', 'PROJ-5']);
    expect((await watch())?.candidates?.map(({ key }) => key)).toEqual([
      'PROJ-1',
      'PROJ-2',
      'PROJ-3',
      'PROJ-4',
      'PROJ-5',
    ]);
  });

  it('does not advance its observed set when admission fails', async () => {
    let allow = false;

    const watch = await open(
      async () => [issue(2)],
      async () => {
        if (!allow) throw new Error('Controlled admission failure');
      },
      true,
    );

    await eventually(async () => Boolean((await watch())?.error));
    // A failure that isn't written for the owner stays generic.
    expect((await watch())?.error).toContain('Check CLI authentication');
    expect((await watch())?.seen).toEqual([]);
    allow = true;
    await eventually(async () => (await watch())?.seen.includes('PROJ-2') === true);
    expect((await watch())?.error).toBeUndefined();
  });

  it('fails closed at the CLI page limit', async () => {
    const watch = await open(
      async () => Array.from({ length: 100 }, (_, index) => issue(index)),
      async () => {
        throw new Error('Intake should not run.');
      },
    );

    await eventually(async () => Boolean((await watch())?.error));
    expect((await watch())?.error).toContain('page limit');
    expect((await watch())?.baseline).toBe(false);
    expect((await watch())?.seen).toEqual([]);
    expect(jiraArgs('project = PROJ')).toContain('0:100');
    expect(jiraInProgressJql(DEFAULT_JIRA_BOARD)).toBe(
      'project = PROJ AND assignee = currentUser() AND status = "In Progress"',
    );
  });

  it("reads another board's projects and building lanes, and nothing without one", async () => {
    const board: JiraBoard = {
      name: 'Platform Ops',
      projectKeys: ['TEST', 'CORE'],
      columns: [
        { name: 'To Do', statuses: [{ id: '1', name: 'To Do' }] },
        {
          name: 'Doing',
          statuses: [
            { id: '3', name: 'In Progress' },
            { id: '4', name: 'Blocked' },
          ],
        },
        { name: 'Done', statuses: [{ id: '5', name: 'Done' }] },
      ],
      stages: { 1: 'new', 3: 'building', 4: 'building', 5: 'done' },
    };

    expect(jiraInProgressJql(board)).toBe(
      'project IN (TEST, CORE) AND assignee = currentUser() AND status IN ("In Progress", "Blocked")',
    );

    const idle = { ...board, stages: { 1: 'new', 5: 'done' } } satisfies JiraBoard;

    expect(await createInProgressReader(async () => idle)(AbortSignal.timeout(1000))).toEqual([]);
  });

  it('moves what an older profile kept on the board into its own document', async () => {
    const harness = await Harness.open(
      new MemoryStorage(),
      { registry: createRegistry(), models: createModels() },
      BACKGROUND_CONTEXT,
    );

    harnesses.push(harness);

    const root = await harness.root(BACKGROUND_CONTEXT, {
      init: async (tx, id) => {
        const board = await tx.doc(BoardDoc, id);

        board.jira = { baseline: true, seen: ['PROJ-1'], lastPoll: '2026-11-01T00:00:00.000Z' };
        board.watcher = '7';
      },
    });

    await root.commit((tx) => moveJiraWatch(tx, root.id), BACKGROUND_CONTEXT);

    expect(await harness.snapshot(JiraDoc, root.id, BACKGROUND_CONTEXT)).toEqual({
      baseline: true,
      seen: ['PROJ-1'],
      lastPoll: '2026-11-01T00:00:00.000Z',
      task: '7',
    });

    const board = await harness.snapshot(BoardDoc, root.id, BACKGROUND_CONTEXT);

    expect(board?.jira).toBeUndefined();
    expect(board?.watcher).toBeUndefined();
  });
});
