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
import type { CreateTicket } from '@visor/shared/chats/ticket';
import { DEFAULT_JIRA_BOARD, jiraInProgressJql } from '@visor/shared/jira/jira-panel';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import { eventually } from '@visor/testing/eventually.fixture';

import {
  createInProgressReader,
  createJiraWatcher,
  JiraDoc,
  JiraReadFailure,
  jiraReadMessage,
  parseJiraIssues,
} from './jira';
import type { JiraReader } from './jira';
import { createJiraCandidateStore } from './runtime';
import { NoTicketProject } from './ticket-projects';

const harnesses: Harness[] = [];
const directories: string[] = [];

afterEach(async () => {
  for (const harness of harnesses.splice(0)) await harness.close(BACKGROUND_CONTEXT);

  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

// What jira-cli 1.7.0 prints for a query that matches nothing: a newline, then this on stderr.
const NO_RESULT = String.raw`printf '\n'; printf '\033[0;31m✗\033[0m No result found for given query in project "CL"\n' >&2; exit 1`;

const SECRET = 'ATATT3xFfGF0-stand-in-token';

const standIn = async (body: string) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-jira-cli-'));
  const command = join(directory, 'jira');

  directories.push(directory);
  await writeFile(command, `#!/bin/sh\n${body}\n`, { mode: 0o755 });

  return command;
};

const readThrough = async (body: string) => createInProgressReader(await standIn(body));

const issue = (number: number): CreateTicket => ({
  key: `PROJ-${number}`,
  summary: 'Local fixture',
  description: 'No Jira access',
});

const open = async (
  read: JiraReader,
  intake: (ticket: CreateTicket) => Promise<unknown>,
  baseline = false,
  readBoard = async () => DEFAULT_JIRA_BOARD,
) => {
  const watcher = createJiraWatcher(25, intake, read, readBoard);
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

  it('takes a new baseline when the board or its Building statuses change', async () => {
    const other: JiraBoard = { ...DEFAULT_JIRA_BOARD, projectKeys: ['OPS'] };
    const idle: JiraBoard = { ...other, stages: {} };
    const ops = (number: number) => ({ ...issue(number), key: `OPS-${number}` });
    const admitted: string[] = [];
    let board = DEFAULT_JIRA_BOARD;
    let onOther = [ops(1), ops(2)];

    const watch = await open(
      async (_signal, asked) => {
        if (asked === idle) return [];

        return asked === other ? onOther : [issue(1)];
      },
      async (ticket) => {
        admitted.push(ticket.key);
      },
      false,
      async () => board,
    );

    const seen = async (keys: string[]) =>
      eventually(async () => Bun.deepEquals((await watch())?.seen, keys));

    await seen(['PROJ-1']);
    board = other;
    await seen(['OPS-1', 'OPS-2']);
    expect(admitted).toEqual([]);

    board = idle;
    await seen([]);
    board = other;
    await seen(['OPS-1', 'OPS-2']);
    expect(admitted).toEqual([]);

    onOther = [...onOther, ops(3)];
    await seen(['OPS-1', 'OPS-2', 'OPS-3']);
    expect(admitted).toEqual(['OPS-3']);
  });

  it("takes a new board's tickets as its baseline even when the sidebar listed them first", async () => {
    const other: JiraBoard = { ...DEFAULT_JIRA_BOARD, projectKeys: ['OPS'] };
    const onOther = [{ ...issue(1), key: 'OPS-1' }];
    const admitted: string[] = [];
    let board = DEFAULT_JIRA_BOARD;

    const listInSidebar = async () => {
      for (const harness of harnesses) {
        const store = createJiraCandidateStore(harness, await harness.root(BACKGROUND_CONTEXT));

        await store.save(store.begin(), onOther);
      }
    };

    const watch = await open(
      async (_signal, asked) => {
        if (asked !== other) return [issue(1)];

        await listInSidebar();

        return onOther;
      },
      async (ticket) => {
        admitted.push(ticket.key);
      },
      false,
      async () => board,
    );

    await eventually(async () => (await watch())?.seen.includes('PROJ-1'));
    board = other;
    await eventually(async () => (await watch())?.seen.includes('OPS-1'));
    expect(admitted).toEqual([]);
  });

  it('keeps a ticket waiting for its project through a new baseline, and none for a new order', async () => {
    const two: JiraBoard = { ...DEFAULT_JIRA_BOARD, projectKeys: ['PROJ', 'OPS'] };
    const reordered: JiraBoard = { ...two, projectKeys: ['OPS', 'PROJ'] };
    const three: JiraBoard = { ...two, projectKeys: ['PROJ', 'OPS', 'WEB'] };
    const linked = new Set(['PROJ']);
    const admitted: string[] = [];
    let board = two;
    let issues = [issue(1)];

    const watch = await open(
      async () => issues,
      async ({ key }) => {
        const project = key.replace(/-.*/, '');

        if (!linked.has(project)) throw new NoTicketProject(key);

        admitted.push(key);
      },
      false,
      async () => board,
    );

    const seen = async (keys: string[]) =>
      eventually(async () => Bun.deepEquals((await watch())?.seen, keys));

    await seen(['PROJ-1']);
    issues = [issue(1), { ...issue(7), key: 'OPS-7' }];
    await eventually(async () => Boolean((await watch())?.waiting));

    board = reordered;
    issues = [...issues, issue(2)];
    await seen(['PROJ-1', 'PROJ-2']);
    expect(admitted).toEqual(['PROJ-2']);

    board = three;
    issues = [...issues, { ...issue(1), key: 'WEB-1' }];
    await seen(['PROJ-1', 'PROJ-2', 'WEB-1']);
    expect((await watch())?.waiting).toContain('OPS');

    linked.add('OPS');
    await seen(['PROJ-1', 'OPS-7', 'PROJ-2', 'WEB-1']);
    expect(admitted).toEqual(['PROJ-2', 'OPS-7']);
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

    const pageLimited = await readThrough(
      `case " $* " in *" --paginate 0:100 "*) printf '[]' ;; *) exit 2 ;; esac`,
    );

    expect(await pageLimited(AbortSignal.timeout(5000), DEFAULT_JIRA_BOARD)).toEqual([]);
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

    expect(await createInProgressReader()(AbortSignal.timeout(1000), idle)).toEqual([]);
  });

  it('reads a query that matches nothing as an empty list, in either shape', async () => {
    const signal = AbortSignal.timeout(5000);

    expect(await (await readThrough(NO_RESULT))(signal, DEFAULT_JIRA_BOARD)).toEqual([]);
    expect(await (await readThrough(`printf '[]'`))(signal, DEFAULT_JIRA_BOARD)).toEqual([]);
  });

  it('fails a real failure without keeping anything it printed', async () => {
    const signal = AbortSignal.timeout(5000);

    for (const body of [
      `echo "401 Unauthorized for ${SECRET}" >&2; exit 1`,
      NO_RESULT.replace('exit 1', 'exit 2'),
      `echo "token ${SECRET}" >&2; ${NO_RESULT}`,
      `printf '{"issues":' ; ${NO_RESULT.replace(String.raw`printf '\n'; `, '')}`,
    ]) {
      const failure = await (
        await readThrough(body)
      )(signal, DEFAULT_JIRA_BOARD).catch((error: unknown) => error);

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
    const directory = await mkdtemp(join(tmpdir(), 'visor-jira-cli-'));

    directories.push(directory);

    const failure = await createInProgressReader(join(directory, 'jira'))(
      AbortSignal.timeout(5000),
      DEFAULT_JIRA_BOARD,
    ).catch((error: unknown) => error);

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
});
