import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
  JiraReadFailure,
  jiraReadMessage,
  moveJiraWatch,
  parseJiraIssues,
} from './jira';
import { NoTicketProject } from './ticket-projects';

const harnesses: Harness[] = [];
const folders: string[] = [];

afterEach(async () => {
  for (const harness of harnesses.splice(0)) await harness.close(BACKGROUND_CONTEXT);

  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

// What jira-cli 1.7.0 prints for a query that matches nothing: a newline, then this on stderr.
const NO_RESULT = String.raw`printf '\n'; printf '\033[0;31m✗\033[0m No result found for given query in project "CL"\n' >&2; exit 1`;

const SECRET = 'ATATT3xFfGF0-stand-in-token';

/** A stand-in `jira` that runs `body` as a shell script, passed by path. */
const standIn = async (body: string) => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-jira-cli-'));
  const command = join(folder, 'jira');

  folders.push(folder);
  await writeFile(command, `#!/bin/sh\n${body}\n`, { mode: 0o755 });

  return command;
};

const readThrough = async (body: string) =>
  createInProgressReader(async () => DEFAULT_JIRA_BOARD, await standIn(body));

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
    expect((await watch())?.error).toBe(
      'Jira polling failed. Visor tries again at the next check.',
    );
    expect((await watch())?.seen).toEqual([]);
    allow = true;
    await eventually(async () => (await watch())?.seen.includes('PROJ-2') === true);
    expect((await watch())?.error).toBeUndefined();
  });

  it('starts the tickets after one whose key links no project, which waits to start until one is linked', async () => {
    const linked = new Set(['PROJ']);
    const admitted: string[] = [];

    const watch = await open(
      async () => [{ ...issue(1), key: 'OPS-1' }, issue(2)],
      async (ticket) => {
        const key = ticket.key.split('-')[0] ?? '';

        if (!linked.has(key)) throw new NoTicketProject(key);

        admitted.push(ticket.key);
      },
      true,
    );

    await eventually(async () => (await watch())?.seen.includes('PROJ-2') === true);
    expect(admitted).toEqual(['PROJ-2']);
    expect((await watch())?.seen).toEqual(['PROJ-2']);
    // The poll read Jira, so it isn't a failure, only a ticket waiting.
    expect((await watch())?.error).toBeUndefined();
    expect((await watch())?.waiting).toBe(
      'Link a project to OPS in Settings under Jira before its tickets can start.',
    );

    linked.add('OPS');
    await eventually(async () => (await watch())?.seen.includes('OPS-1') === true);
    expect(admitted).toEqual(['PROJ-2', 'OPS-1']);
    expect((await watch())?.waiting).toBeUndefined();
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

  it('reads a query that matches nothing as an empty list, in either shape', async () => {
    const signal = AbortSignal.timeout(5000);

    expect(await (await readThrough(NO_RESULT))(signal)).toEqual([]);
    expect(await (await readThrough(`printf '[]'`))(signal)).toEqual([]);
  });

  it('fails a real failure without keeping anything it printed', async () => {
    const signal = AbortSignal.timeout(5000);

    for (const body of [
      `echo "401 Unauthorized for ${SECRET}" >&2; exit 1`,
      // The no-result line counts only on its own, from exit 1 with nothing on stdout.
      NO_RESULT.replace('exit 1', 'exit 2'),
      `echo "token ${SECRET}" >&2; ${NO_RESULT}`,
      `printf '{"issues":' ; ${NO_RESULT.replace("printf '\\n'; ", '')}`,
    ]) {
      const failure = await (await readThrough(body))(signal).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(JiraReadFailure);
      expect(failure).toMatchObject({ kind: 'other' });
      expect(Bun.inspect(failure)).not.toContain(SECRET);
      expect(Bun.inspect(failure)).not.toContain('No result');
      expect(jiraReadMessage(failure)).toBe(
        "The Jira CLI couldn't read your assigned tickets. Run `jira me` to check it can reach Jira.",
      );
    }
  });

  it('says when the CLI is missing', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'visor-jira-cli-'));

    folders.push(folder);

    const failure = await createInProgressReader(
      async () => DEFAULT_JIRA_BOARD,
      join(folder, 'jira'),
    )(AbortSignal.timeout(5000)).catch((error: unknown) => error);

    expect(failure).toMatchObject({ kind: 'missing' });
    expect(jiraReadMessage(failure)).toContain("Visor can't find the Jira CLI");
  });

  it('records a clean poll when nothing is in the building lane', async () => {
    const admitted: string[] = [];

    const watch = await open(await readThrough(NO_RESULT), async (ticket) => {
      admitted.push(ticket.key);
    });

    await eventually(async () => (await watch())?.baseline === true);

    const after = await watch();

    expect(after?.error).toBeUndefined();
    expect(after?.lastPoll).toBeString();
    expect(after?.seen).toEqual([]);
    expect(after?.candidates).toEqual([]);
    expect(admitted).toEqual([]);
  });

  it('records a failed read with its own message and none of what the CLI printed', async () => {
    const watch = await open(
      await readThrough(`echo "401 Unauthorized for ${SECRET}" >&2; exit 1`),
      async () => undefined,
    );

    await eventually(async () => Boolean((await watch())?.error));
    expect((await watch())?.error).toBe(jiraReadMessage(new JiraReadFailure('other')));
    expect((await watch())?.baseline).toBe(false);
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
