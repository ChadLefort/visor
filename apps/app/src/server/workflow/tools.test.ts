import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { DEVVM_MISSING } from '@visor/shared/vms/vm-protocol';
import { DEFAULT_WORKFLOW, workflowLookup } from '@visor/shared/workflow/workflow-config';
import type { NamedWorkflow } from '@visor/shared/workflow/workflow-config';

import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  seedProjects,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import type { ItemRuntime } from '~/server/vms/project-runtime';
import type { Workspaces } from '~/server/workspaces/managed';
import type { ManagedCli } from '~/server/workspaces/managed-cli';

import { ItemDoc, requireItem } from './documents';
import { createWorkspaceTools } from './tools';

const cleanup: (() => Promise<void>)[] = [];

const onHost = async (): Promise<ItemRuntime> => ({ workspaceRuntime: 'host' });
const noCouncil = async () => undefined;

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

type Link = { kind: string; target: string; title?: string; remove?: boolean };

const linked = async (calls: Link[]) => {
  const root = await mkdtemp(join(tmpdir(), 'pi-links-'));

  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await Bun.spawn(['git', 'init', '--quiet', root], { env: process.env }).exited;

  const { options, faux } = createFixtureModels();

  faux.setResponses([
    ...calls.map((args) =>
      fauxAssistantMessage(fauxToolCall('link', args), { stopReason: 'toolUse' }),
    ),
    fauxAssistantMessage('Done.'),
  ]);

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      jiraProjects: { PROJ: [root] },
      database: join(root, 'state.sqlite'),
    },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(() => app.close());
  await seedProjects(app, [root]);

  const chat = await app.chats.createChat(
    { content: 'Link these resources.', folder: root, mode: 'folder' },
    FIXTURE_OWNER,
  );

  const conversation = await app.harness.conversation(
    await app.conversations.conversationId(chat.key),
    BACKGROUND_CONTEXT,
  );

  await conversation?.waitForIdle(BACKGROUND_CONTEXT);

  return (await app.conversations.snapshot(chat.key)).ticket;
};

test('a sandboxed chat cannot prepare a workspace, which runs on the host', async () => {
  const asked: string[] = [];

  const workspaces = {
    listServices: async () => {
      asked.push('list');

      return [];
    },
    prepare: async () => {
      asked.push('prepare');

      throw new Error('prepared');
    },
  } as unknown as Workspaces;

  const api = {
    conversationId: 'chat',
    snapshot: async () => ({ item: { kind: 'chat', sourceRepo: '/repo', sandboxed: true } }),
  } as unknown as ToolExecutionApi;

  const [tool] = createWorkspaceTools(
    () => workspaces,
    async () => loadConfig({}),
    async () => [],
    async () => () => DEFAULT_WORKFLOW,
    onHost,
    noCouncil,
  );

  await expect(
    tool.execute({ branch: 'fix', services: [] }, api, BACKGROUND_CONTEXT),
  ).rejects.toThrow("A sandboxed chat can't prepare a workspace");
  expect(asked).toEqual([]);
});

test('work Visor started in a VM says why it has none, and its agent cannot take it to the host', async () => {
  const item = { kind: 'chat', origin: 'agent', sourceRepo: '/repo', workspaceRuntime: 'vm' };
  let prepares = 0;

  const workspaces = {
    listServices: async () => [],
    prepare: async () => {
      prepares += 1;

      throw new Error(DEVVM_MISSING);
    },
  } as unknown as Workspaces;

  const api = {
    conversationId: 'chat',
    snapshot: async () => ({ item }),
    commit: async (change: (tx: unknown) => Promise<unknown>) =>
      change({ doc: async () => ({ item }) }),
    output: () => undefined,
  } as unknown as ToolExecutionApi;

  const [tool] = createWorkspaceTools(
    () => workspaces,
    async () => loadConfig({}),
    async () => [],
    async () => () => DEFAULT_WORKFLOW,
    onHost,
    noCouncil,
  );

  const prepare = (runtime?: 'host') =>
    tool.execute(
      { branch: 'fix', services: [], ...(runtime ? { runtime } : {}) },
      api,
      BACKGROUND_CONTEXT,
    );

  await expect(prepare()).rejects.toThrow(DEVVM_MISSING);
  await expect(prepare('host')).rejects.toThrow('was started to run in a VM');
  expect(prepares).toBe(1);
  expect(item.workspaceRuntime).toBe('vm');
});

const SERVICES = [
  { id: 'site-client', kind: 'client', dependencies: ['site-api'] },
  { id: 'site-api', kind: 'api', dependencies: [] },
] as const;

const prepareIn = (services: string[]) => {
  const prepared: string[][] = [];

  const workspaces = {
    listServices: async () => SERVICES,
    prepare: async (_owner: unknown, request: { services: string[] }) => {
      prepared.push(request.services);

      return { workspace: '/worktree', branch: 'fix', services: [], notes: [], mode: 'host' };
    },
  } as unknown as Workspaces;

  const api = {
    conversationId: 'chat',
    snapshot: async () => ({ item: { kind: 'chat', sourceRepo: '/repo' } }),
    commit: async () => undefined,
    output: () => undefined,
  } as unknown as ToolExecutionApi;

  const [tool] = createWorkspaceTools(
    () => workspaces,
    async () => loadConfig({}),
    async () => [],
    async () => () => DEFAULT_WORKFLOW,
    onHost,
    noCouncil,
  );

  return {
    prepared,
    run: () => tool.execute({ branch: 'fix', services }, api, BACKGROUND_CONTEXT),
  };
};

test('prepare_workspace refuses a service the repository lacks, naming the ones it can run', async () => {
  const { prepared, run } = prepareIn(['site-api', 'site-web']);

  await expect(run()).rejects.toThrow(
    'This repository has no service site-web. It can run `site-client` (client, needs site-api); `site-api` (api).',
  );
  expect(prepared).toEqual([]);
});

test('prepare_workspace without services names the ones the repository can run', async () => {
  const { prepared, run } = prepareIn([]);
  const result = await run();

  expect(prepared).toEqual([[]]);
  expect(JSON.stringify(result.output)).toContain(
    'No dev servers are running. This repository can run `site-client` (client, needs site-api); `site-api` (api). To start any, call `prepare_workspace` again with this branch and their IDs.',
  );
});

test("prepare_workspace waits for a stage that can change files in the item's own workflow", async () => {
  const writableResearch: NamedWorkflow = {
    id: 'hands-on',
    name: 'Hands on',
    stages: DEFAULT_WORKFLOW.stages.map((stage) => ({ ...stage, readOnly: false })),
  };

  const workflowOf = workflowLookup({ workflow: DEFAULT_WORKFLOW, workflows: [writableResearch] });

  const workspaces = {
    listServices: async () => [],
    prepare: async () => {
      throw new Error('Prepared.');
    },
  } as unknown as Workspaces;

  const prepare = (workflow?: string) => {
    const item = { kind: 'coding', sourceRepo: '/repo', stage: 'research', status: 'running' };

    const api = {
      conversationId: 'ticket',
      snapshot: async (doc: unknown) =>
        doc === ItemDoc ? { item: { ...item, ...(workflow ? { workflow } : {}) } } : undefined,
    } as unknown as ToolExecutionApi;

    const [tool] = createWorkspaceTools(
      () => workspaces,
      async () => loadConfig({}),
      async () => [],
      async () => workflowOf,
      onHost,
      noCouncil,
    );

    return tool.execute({ branch: 'fix', services: [] }, api, BACKGROUND_CONTEXT);
  };

  await expect(prepare('hands-on')).rejects.toThrow('Prepared.');
  await expect(prepare()).rejects.toThrow(
    'The worktree is created when Reproduce or Implement begins. This repository runs no services.',
  );
});

test('prepare_workspace names runnable services when refused in a read-only stage', async () => {
  const prepared: unknown[] = [];

  const workspaces = {
    listServices: async () => SERVICES,
    prepare: async (input: unknown) => {
      prepared.push(input);
      throw new Error('Prepared.');
    },
  } as unknown as Workspaces;

  const api = {
    conversationId: 'ticket',
    snapshot: async (doc: unknown) =>
      doc === ItemDoc
        ? { item: { kind: 'coding', sourceRepo: '/repo', stage: 'branch', status: 'running' } }
        : undefined,
  } as unknown as ToolExecutionApi;

  const [tool] = createWorkspaceTools(
    () => workspaces,
    async () => loadConfig({}),
    async () => [],
    async () => () => DEFAULT_WORKFLOW,
    onHost,
    noCouncil,
  );

  await expect(
    tool.execute({ branch: 'fix', services: [] }, api, BACKGROUND_CONTEXT),
  ).rejects.toThrow(
    'The worktree is created when Reproduce or Implement begins. This repository can run `site-client` (client, needs site-api); `site-api` (api).',
  );
  expect(prepared).toEqual([]);
});

const choosingAgent =
  (paths: readonly string[], results: string[]) => (transcript: TranscriptContext) => {
    const last = transcript.messages.findLast((message) => message.role !== 'system');

    if (last?.role === 'toolResult' && last.toolName === 'tool_search') {
      return fauxAssistantMessage(fauxToolCall('choose_project', { path: paths[0] }), {
        stopReason: 'toolUse',
      });
    }

    if (last?.role === 'toolResult') {
      results.push(
        last.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n'),
      );

      const next = paths[results.length];

      return next
        ? fauxAssistantMessage(fauxToolCall('choose_project', { path: next }), {
            stopReason: 'toolUse',
          })
        : fauxAssistantMessage('Moved.');
    }

    return fauxAssistantMessage(fauxToolCall('tool_search', { query: 'choose project' }), {
      stopReason: 'toolUse',
    });
  };

test('a ticket whose key links several projects starts in the first, and its agent moves it to another it links that has no VM', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-choose-project-'));
  const site = join(root, 'site');
  const api = join(root, 'api');
  const vault = join(root, 'vault');
  const results: string[] = [];

  cleanup.push(() => rm(root, { recursive: true, force: true }));

  for (const folder of [site, api, vault]) {
    await Bun.spawn(['git', 'init', '--quiet', folder], { env: process.env }).exited;
  }

  const { options, faux } = createFixtureModels();

  faux.setResponses(Array.from({ length: 6 }, () => choosingAgent([api, root, vault], results)));

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      jiraProjects: { PROJ: [site, api, vault] },
      database: join(root, 'state.sqlite'),
    },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(() => app.close());

  await app.projects.editProject({
    path: vault,
    name: 'vault',
    color: 'default',
    icon: 'auto',
    vm: vault,
  });

  const started = await app.jira.createTicket({
    key: 'PROJ-1',
    summary: 'Fix the API',
    description: '',
  });

  expect(started).toMatchObject({ repository: site, workspaceRuntime: 'host' });

  const conversation = await app.harness.conversation(
    await app.conversations.conversationId('PROJ-1'),
    BACKGROUND_CONTEXT,
  );

  await conversation?.waitForIdle(BACKGROUND_CONTEXT);

  expect(results[0]).toBe(
    `PROJ-1 now works in ${api}, which is your working directory until you prepare its worktree.`,
  );
  expect(results[1]).toContain(
    `Choose one of the projects PROJ-1 links: ${site}, ${api}, ${vault}.`,
  );
  expect(results[2]).toContain(`${vault} runs in a VM, and a ticket can’t move into one.`);

  const moved = (await app.conversations.snapshot('PROJ-1')).ticket;

  expect(moved).toMatchObject({ repository: api, workspaceRuntime: 'host' });
  expect(moved.vm).toBeUndefined();
});

test('link adds Jira tickets beside the first and switches current PR while retaining previous PRs', async () => {
  const first = 'https://github.com/example/site/pull/7';
  const second = 'https://github.com/example/api/pull/9';

  const ticket = await linked([
    { kind: 'ticket', target: 'PROJ-1', title: 'First' },
    { kind: 'ticket', target: 'PROJ-2', title: 'Second' },
    { kind: 'pull_request', target: first },
    { kind: 'pull_request', target: second },
    { kind: 'pull_request', target: second },
  ]);

  expect(ticket.linkedTicket).toEqual({ key: 'PROJ-1', summary: 'First' });
  expect(ticket.linkedTickets).toEqual([{ key: 'PROJ-2', summary: 'Second' }]);
  expect(ticket.pullRequest).toEqual({ number: 9, url: second });
  expect(ticket.pullRequests).toEqual([
    { number: 7, url: first },
    { number: 9, url: second },
  ]);
});

test('URL and container links update titles, remove independently and keep the newest twelve', async () => {
  const urls = Array.from({ length: 13 }, (_, i) => ({
    kind: 'url',
    target: `https://example.com/${i}`,
  }));

  const ticket = await linked([
    ...urls,
    { kind: 'url', target: 'https://example.com/1', title: 'Preview' },
    { kind: 'container', target: 'pi-site', title: 'Database' },
    { kind: 'container', target: 'pi-site', title: 'Dev database' },
    { kind: 'url', target: 'https://example.com/3', remove: true },
  ]);

  expect(ticket.links).toHaveLength(11);
  expect(ticket.links?.slice(-2)).toEqual([
    { kind: 'url', target: 'https://example.com/1', title: 'Preview' },
    { kind: 'container', target: 'pi-site', title: 'Dev database' },
  ]);
  expect(
    ticket.links?.some((link) => ['/0', '/2', '/3'].some((suffix) => link.target.endsWith(suffix))),
  ).toBe(false);
});

test('invalid links and removing tickets or PRs leave the stored links alone', async () => {
  const ticket = await linked([
    { kind: 'ticket', target: 'PROJ-1' },
    { kind: 'ticket', target: 'PROJ-2', remove: true },
    { kind: 'ticket', target: 'bad key' },
    { kind: 'pull_request', target: 'https://example.com/pull/1' },
    { kind: 'pull_request', target: 'https://github.com/a/b/pull/1', remove: true },
    { kind: 'url', target: 'javascript:alert(1)' },
    { kind: 'url', target: 'not a URL' },
    { kind: 'container', target: 'bad/name' },
    { kind: 'container', target: 'temporary' },
    { kind: 'container', target: 'temporary', remove: true },
  ]);

  expect(ticket.linkedTicket).toEqual({ key: 'PROJ-1' });
  expect(ticket.pullRequest).toBeUndefined();
  expect(ticket.links).toEqual([]);
});

test.each([
  { stage: 'research' as const, workspace: true, blocked: 'Research is read-only' },
  { stage: 'implement' as const, workspace: false, blocked: 'Call prepare_workspace first' },
  { stage: 'implement' as const, workspace: true, blocked: undefined },
])('managed restart guard (%j)', async ({ stage, workspace, blocked }) => {
  const root = await mkdtemp(join(tmpdir(), 'pi managed guard-'));
  const executable = join(root, 'visor');
  const { options, faux } = createFixtureModels();

  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await writeFile(executable, '#!/bin/sh\nprintf "fixture restart: "\ncat\n', { mode: 0o755 });
  faux.setResponses([fauxAssistantMessage('Ready.')]);

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      jiraProjects: { PROJ: [root] },
      database: join(root, 'state.sqlite'),
    },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(() => app.close());
  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Recover a service.', description: '' });

  const id = await app.conversations.conversationId('PROJ-1');
  const conversation = await app.harness.conversation(id, BACKGROUND_CONTEXT);

  await conversation?.waitForIdle(BACKGROUND_CONTEXT);
  await app.harness.commit(async (tx) => {
    const item = await requireItem(tx, id);

    item.stage = stage;
    item.workspace = workspace ? root : undefined;
  }, BACKGROUND_CONTEXT);

  const input = JSON.stringify({ workspace: root, services: ['astro-site'] });
  const command = `printf '%s' '${input}' | '${executable}' managed restart`;

  faux.setResponses([
    fauxAssistantMessage(fauxToolCall('bash', { command }), { stopReason: 'toolUse' }),
    fauxAssistantMessage('Done.'),
  ]);
  await app.conversations.message(
    'PROJ-1',
    'Recover the managed service.',
    'followUp',
    'recover-service',
  );
  await conversation?.waitForIdle(BACKGROUND_CONTEXT);

  const result = (await app.conversations.snapshot('PROJ-1')).messages.find(
    (message) => message.toolName === 'bash' && message.toolPhase === 'result',
  );

  expect(result?.text).toContain(
    blocked ?? JSON.stringify(`fixture restart: ${input}`).slice(1, -1),
  );

  if (blocked) expect(result?.text).not.toContain('fixture restart:');
});

test.each([
  { runtime: 'vm', fails: true, running: false },
  { runtime: 'vm', fails: false, running: false },
  { runtime: 'vm', fails: false, running: true },
  { runtime: 'host', fails: false, running: false },
  { runtime: 'host', fails: false, running: true },
  { runtime: 'host', fails: false, running: false, unmanaged: true },
  { runtime: 'vm', fails: false, running: false, unmanaged: true },
])('prepare runtime and recovery (%j)', async ({ runtime, fails, running, unmanaged }) => {
  const root = await mkdtemp(join(tmpdir(), 'pi-runtime-'));
  const modes: string[] = [];
  const results: string[] = [];

  cleanup.push(
    () => rm(root, { recursive: true, force: true }),
    () => rm(`${root}.worktrees`, { recursive: true, force: true }),
  );
  await Bun.spawn(['git', 'init', '--quiet', root], { env: process.env }).exited;

  await Bun.write(join(root, 'package.json'), JSON.stringify({ name: 'site' }));

  const executable = join(root, 'bin', 'visor');
  const named = process.env.VISOR_CLI_PATH;

  await Bun.write(executable, '#!/bin/sh\n');
  await chmod(executable, 0o755);
  cleanup.push(async () => {
    if (named === undefined) delete process.env.VISOR_CLI_PATH;
    else process.env.VISOR_CLI_PATH = named;
  });
  process.env.VISOR_CLI_PATH = executable;

  const cli: ManagedCli = {
    services: async () =>
      unmanaged ? [] : [{ id: 'astro-site', kind: 'client', dependencies: [], setupFiles: [] }],
    prepare: async ({ root: parent, name, branch, mode }) => {
      const workspace = join(parent, name);

      modes.push(mode ?? 'host');

      if (fails) throw new Error('install failed');

      await Bun.spawn(['git', 'init', '--quiet', workspace], { env: process.env }).exited;

      return { workspace, branch, baseCommit: 'abc123' };
    },
    start: async (input) => ({
      services: running
        ? [
            {
              service: 'astro-site',
              port: 3456,
              origin: 'http://change.astro-site.site.localhost',
            },
          ]
        : [],
      ...(input.mode === 'vm' ? { notes: ['Test users sign in with `password`.'] } : {}),
    }),
    status: async () => ({ running: false, services: [], phone: [] }),
    phone: async (_workspace, service) => ({
      service,
      port: 3100,
      urls: ['http://10.0.1.2:3100'],
    }),
    stop: async () => ({ stopped: 0 }),
    remove: async () => ({ removed: true }),
  };

  const { options, faux } = createFixtureModels();

  const prepare = (runtime: string) =>
    fauxAssistantMessage(
      fauxToolCall('prepare_workspace', {
        branch: 'change',
        services: running ? ['astro-site'] : [],
        runtime,
      }),
      {
        stopReason: 'toolUse',
      },
    );

  faux.setResponses(
    [
      prepare(runtime),
      prepare(runtime === 'host' ? 'vm' : 'host'),
      fauxAssistantMessage('Done.'),
    ].map((response) => (transcript: TranscriptContext) => {
      const last = transcript.messages.findLast((message) => message.role !== 'system');

      if (last?.role === 'toolResult') {
        results.push(
          last.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n'),
        );
      }

      return response;
    }),
  );

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      jiraProjects: { PROJ: [root] },
      database: join(root, 'state.sqlite'),
    },
    storage: new MemoryStorage(),
    modelOptions: options,
    managedCli: () => cli,
  });

  cleanup.push(() => app.close());
  await seedProjects(app, [root]);

  const chat = await app.chats.createChat(
    { content: `Prepare a ${runtime} worktree.`, folder: root, mode: 'folder' },
    FIXTURE_OWNER,
  );

  const conversation = await app.harness.conversation(
    await app.conversations.conversationId(chat.key),
    BACKGROUND_CONTEXT,
  );

  await conversation?.waitForIdle(BACKGROUND_CONTEXT);

  const other = runtime === 'host' ? 'vm' : 'host';

  if (fails) {
    expect(modes).toEqual([runtime, other]);
    expect((await app.conversations.snapshot(chat.key)).ticket.workspaceRuntime).toBe(other);
    expect(results[0]).toContain('install failed');
    expect(results[0]).not.toContain('Host CLI path');
    expect(results[1]).toContain('install failed');

    return;
  }

  expect(modes).toEqual([runtime]);
  expect((await app.conversations.snapshot(chat.key)).ticket.workspaceRuntime).toBe(runtime);
  expect(results[1]).toContain('its runtime is fixed once it exists');

  if (unmanaged) {
    expect(results[0]).toContain("start the project's own dev script in the background");
    expect(results[0]).not.toContain('managed restart');
    expect(results[0]).not.toContain('Only `prepare_workspace` starts services');
    expect(results[0]?.includes('It runs inside the VM, so check it from there')).toBe(
      runtime === 'vm',
    );

    return;
  }

  expect(results[0]).toContain(
    running ? 'http://change.astro-site.site.localhost' : 'No dev servers',
  );
  expect(results[0]).toContain("only this workspace's managed services");
  expect(results[0]).toContain('checkout-built or bundled, not PATH');
  expect(results[0]).toContain(`shown as JSON, not shell syntax): ${JSON.stringify(executable)}`);
  expect(results[0]).not.toContain('<cli>');
  expect(results[0]).toContain('Only `prepare_workspace` starts services');
  expect(results[0]).toContain('it can restart the ones that run and change their ports');
  expect(results[0]).toContain(
    "Never kill arbitrary ports or touch another workspace's services unless the owner asks you to",
  );
  expect(results[0]).not.toContain('Do not start them by hand');

  if (runtime === 'vm') expect(results[0]).toContain('Shell commands run in a Linux VM');

  expect(results[0]?.includes("The project's Git hooks don't run in this worktree")).toBe(
    runtime === 'vm',
  );

  if (runtime === 'vm' && running) {
    expect(results[0]).toContain('Test users sign in with `password`.');
  }

  expect(results[0]).toContain(
    'After changing API source, migrations or env files, run `managed restart` for that service',
  );
  expect(results[0]).toContain('`managed status`, `managed stop` or `managed restart`');
  expect(results[0]).toContain(
    `JSON stdin: ${JSON.stringify({ workspace: (await app.conversations.snapshot(chat.key)).ticket.workspace })}`,
  );
  expect(results[0]).toContain('Omit `services` to restart all recorded services');
  expect(results[0]).toContain('only the recorded IDs to restart');
  expect(results[0]).toContain(
    'Restart preserves the managed environment, recorded ports and URLs',
  );
  expect(results[0]).toContain('Use this executable without asking again');
  expect(results[0]).toContain(
    'never starts/restarts unselected dependencies or recreates/restarts the global `visor-managed-proxy`',
  );
});
