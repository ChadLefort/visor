import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT, withCancel } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { configure, MemoryStorage } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';
import type { BashExecution } from '@earendil-works/pi-durable/tools';
import { singleQuote } from '@visor/shared/terminal/shell-quote';
import { eventually } from '@visor/testing/eventually.fixture';

import { createConfinement } from '~/server/files/confinement';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createSandboxedCodingTools } from '~/server/sandbox/tools';
import { ItemDoc, ParentDoc, requireItem, WorkspaceDoc } from '~/server/workflow/documents';

import { prepareWorkspaceExecution } from './execution';

const cleanup: (() => Promise<void>)[] = [];

const VM_SHELL = [
  'sh',
  '-c',
  'if command -v bash >/dev/null 2>&1; then exec bash -lc "$1"; else exec sh -lc "$1"; fi',
  'pi',
];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-vm-exec-'));
  const workspace = join(root, 'worktree');
  const binary = join(root, "fake cli's executable");
  const record = join(root, 'request');

  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(workspace, 'src'), { recursive: true });
  // oxlint-disable-next-line visor/comments -- the background service start races the exec request into one file
  // Visor may also start an item's services through this CLI in the background, and that request
  // would race the exec one into the same file, so only exec is recorded.
  await Bun.write(
    binary,
    `#!/bin/sh\nif [ "$2" = exec ]; then cat > ${singleQuote(record)}; else cat > /dev/null; fi\nprintf 'vm stdout\\n'\nprintf 'vm stderr\\n' >&2\nexit 7\n`,
  );
  await chmod(binary, 0o755);

  const named = process.env.VISOR_CLI_PATH;

  cleanup.push(async () => {
    if (named === undefined) delete process.env.VISOR_CLI_PATH;
    else process.env.VISOR_CLI_PATH = named;
  });
  process.env.VISOR_CLI_PATH = binary;

  return { root, workspace, binary, record };
};

const apiFor = (workspace: string, cwd: string, mode: 'host' | 'vm' = 'vm') => {
  const printed: string[] = [];

  const api = {
    conversationId: 'child',
    env: new NodeExecutionEnv({ cwd }),
    snapshot: async (doc: unknown, owner: string) => {
      if (doc === ParentDoc) return { owner: 'primary' };

      if (doc === WorkspaceDoc) {
        expect(owner).toBe('primary');

        return { workspace, sourceRepo: workspace, mode };
      }

      return {};
    },
    output: (text: string) => printed.push(text),
    retainedOutput: () => ({ text: printed.join(''), truncated: false }),
    diagnostic: () => {},
  } as unknown as ToolExecutionApi;

  return { api, printed };
};

test('bash streams managed exec output, preserves its exit code and quotes JSON argv and relative cwd', async () => {
  const { root, workspace, record } = await fixture();
  const alias = join(root, 'alias');

  await symlink(workspace, alias);

  const { api, printed } = apiFor(workspace, join(alias, 'src'));
  const command = 'printf "%s" "quoted \' value $(echo unchanged)"\nprintf second';

  const tool = createSandboxedCodingTools({
    confinement: createConfinement('/memory'),
    prepareWorkspace: prepareWorkspaceExecution,
  }).tools!.find((tool) => tool.name === 'bash')!;

  const result = await tool.execute({ command } as never, api, BACKGROUND_CONTEXT);

  expect(result.isError).toBe(true);
  expect(result.structuredOutput).toMatchObject({ exitCode: 7 });
  expect(printed.join('')).toContain('vm stdout');
  expect(printed.join('')).toContain('vm stderr');
  expect(await Bun.file(record).json()).toEqual({
    workspace,
    argv: [...VM_SHELL, command],
    cwd: 'src',
  });
});

test('host tools stay on the host, mixed scripts require separate calls, and other commands use saved mode', async () => {
  const { root, workspace, binary } = await fixture();
  const { api } = apiFor(workspace, workspace);

  const execution = (command: string, cwd = workspace): BashExecution => ({
    command,
    cwd,
    env: {},
    inheritEnv: true,
  });

  for (const command of [
    'git status',
    'env GH_PAGER=cat gh pr view 1',
    'command jira issue view PROJ-1',
    'cd src && git diff',
    `echo '{"workspace":"/w"}' | visor managed status`,
    `${singleQuote(binary)} managed start <<< '{"workspace":"/w","services":["web"]}'`,
    'echo $(git status)',
    'git status 2>&1',
    'git fetch 2>/dev/null',
    "printf 'Fix it' > /tmp/body.md && gh pr create --body-file /tmp/body.md",
    'git show main:a.ts > src/a.ts',
    "git show main:'app/[id]/page.tsx' > 'app/[id]/page.tsx'",
    `git show main:'src/$id.tsx' > src/"\\$id.tsx"`,
    "git show main:'src/$id.tsx' > src/'$id.tsx'",
    String.raw`git commit -m $'Fix it\n\nFor good'`,
    `git diff > ${singleQuote(join(workspace, 'changes.patch'))}`,
  ]) {
    const input = execution(command);

    await prepareWorkspaceExecution(input, api, BACKGROUND_CONTEXT);
    expect(input.command).toBe(command);
  }

  for (const command of [
    'git status && bun test',
    'git status && sh scripts/test.sh',
    'git status && bash scripts/test.sh',
    'git status && dash scripts/test.sh',
    "git status && eval 'printf test'",
    'echo $(git status) && bun test',
    'visor managed status && bun test',
    "sh -lc 'git status'",
    "sh -lc 'git status && bun test'",
  ]) {
    await expect(
      prepareWorkspaceExecution(execution(command), api, BACKGROUND_CONTEXT),
    ).rejects.toThrow('separate shell calls');
  }

  await symlink(root, join(workspace, 'out'));
  await symlink(join(root, 'planted'), join(workspace, 'planted.txt'));

  for (const command of [
    "printf 'x' >> ~/.zshrc; git status",
    'git diff > ~/out.patch',
    'git diff > "$HOME/out.patch"',
    `git diff > '$HOME/out.patch' > $HOME/out.patch`,
    'git diff > >(tee -a ~/.zshrc)',
    'git diff --no-index <(touch ~/planted) a.ts',
    'git() { touch ~/planted; }; git status',
    'cd ~ && echo x > .zshrc && git status',
    'git diff > ../out.patch',
    'git diff > out/out.patch',
    'git diff > out/../out.patch',
    'git diff > planted.txt',
    'echo x > .git/hooks/pre-commit; git status',
    'echo {$(touch ~/planted),a}; git status',
    'echo $"$(touch ~/planted)"; git status',
    "printf -v 'a[$(touch ~/planted)]' 1; git status",
    "a='x[$(touch ~/planted)]'; echo $((a)); git status",
    "[[ -v 'a[$(touch ~/planted)]' ]] && git status",
    "a='x[$(touch ~/planted)]'; echo ${!a}; git status",
    "a='$(touch ~/planted)'; echo ${a@P}; git status",
  ]) {
    await expect(
      prepareWorkspaceExecution(execution(command), api, BACKGROUND_CONTEXT),
    ).rejects.toThrow('separate shell calls');
  }

  const host = execution('bun test');
  const outside = execution('bun test', root);

  await prepareWorkspaceExecution(
    host,
    apiFor(workspace, workspace, 'host').api,
    BACKGROUND_CONTEXT,
  );
  await prepareWorkspaceExecution(outside, api, BACKGROUND_CONTEXT);
  expect(host.command).toBe('bun test');
  expect(outside.command).toBe('bun test');

  await Bun.write(join(workspace, 'package.json'), JSON.stringify({ name: '@bookshop/root' }));

  const claimed = execution('bun test');
  const lint = execution('visor api lint');

  await prepareWorkspaceExecution(claimed, api, BACKGROUND_CONTEXT);
  await prepareWorkspaceExecution(lint, api, BACKGROUND_CONTEXT);
  expect(claimed.command).toContain(`${singleQuote(binary)} managed exec`);
  expect(lint.command).toContain(`${singleQuote(binary)} managed exec`);
});

test('a missing claimed workspace leaves host commands unwrapped after failed preparation', async () => {
  const { root, workspace, record } = await fixture();
  const { api } = apiFor(workspace, root);

  await rm(workspace, { recursive: true });

  for (const command of ['git status', 'printf host']) {
    const execution: BashExecution = { command, cwd: root, env: {}, inheritEnv: true };

    await prepareWorkspaceExecution(execution, api, BACKGROUND_CONTEXT);
    expect(execution.command).toBe(command);
  }

  expect(await Bun.file(record).exists()).toBe(false);
});

test.each([true, false])(
  'VM shell supports bash and falls back to sh (bash available: %s)',
  async (bash) => {
    const { root, workspace, record } = await fixture();
    const { api } = apiFor(workspace, workspace);
    const shells = join(root, 'shells');

    await mkdir(shells);
    await symlink('/bin/sh', join(shells, 'sh'));

    if (bash) await symlink('/bin/bash', join(shells, 'bash'));

    const command = bash
      ? 'set -o pipefail; [[ -n "$BASH_VERSION" ]] && printf "%s" "bash works"'
      : 'printf "%s" "sh works"';

    const tool = createSandboxedCodingTools({
      confinement: createConfinement('/memory'),
      prepareWorkspace: prepareWorkspaceExecution,
    }).tools!.find((tool) => tool.name === 'bash')!;

    await tool.execute({ command } as never, api, BACKGROUND_CONTEXT);

    const { argv } = await Bun.file(record).json();

    const child = Bun.spawn(['/bin/sh', ...argv.slice(1)], {
      cwd: workspace,
      env: { ...process.env, PATH: shells },
      stdout: 'pipe',
      stderr: 'pipe',
    });

    expect(await new Response(child.stdout).text()).toBe(bash ? 'bash works' : 'sh works');
    expect(await child.exited).toBe(0);
  },
);

test('the real workflow guard sees the original command before bash routes a VM workspace', async () => {
  const { root, workspace, record } = await fixture();
  const { options, faux } = createFixtureModels();

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      database: join(root, 'state.sqlite'),
      jiraProjects: { PROJ: [workspace] },
    },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(() => app.close());
  await app.jira.createTicket({ key: 'PROJ-1', summary: 'VM routing', description: '' });

  const id = await app.conversations.conversationId('PROJ-1');
  const conversation = await app.harness.conversation(id, BACKGROUND_CONTEXT);

  if (!conversation) throw new Error('Missing test conversation.');

  await conversation.waitForIdle(BACKGROUND_CONTEXT);
  await app.harness.commit(async (tx) => {
    Object.assign(await tx.doc(WorkspaceDoc, id), {
      workspace,
      sourceRepo: workspace,
      mode: 'vm',
    });
    Object.assign(await requireItem(tx, id), { workspace, stage: 'research', status: 'running' });
    await configure(tx, id, { cwd: workspace });
  }, BACKGROUND_CONTEXT);

  const results: string[] = [];
  const commands = ['pwd', 'touch forbidden-file', 'gh pr merge 12'];

  faux.setResponses([
    ...commands.map(
      (command) => (transcript: { messages: { role: string; content: unknown }[] }) => {
        const last = transcript.messages.at(-1);

        if (last?.role === 'toolResult') results.push(JSON.stringify(last.content));

        return fauxAssistantMessage(fauxToolCall('bash', { command }), { stopReason: 'toolUse' });
      },
    ),
    (transcript) => {
      results.push(JSON.stringify(transcript.messages.at(-1)?.content));

      return fauxAssistantMessage('Done.');
    },
  ]);
  await app.conversations.message('PROJ-1', 'Inspect the workspace.', 'followUp', 'vm-guard-check');
  await conversation.waitForIdle(BACKGROUND_CONTEXT);
  expect((await Bun.file(record).json()).argv).toEqual([...VM_SHELL, 'pwd']);
  expect(results[0]).toContain('vm stdout');
  expect(results[1]).toContain('read-only');
  expect(results[2]).toContain('merge');
});

test('a stopped VM reports exec exit 2 without falling back to the host', async () => {
  const { workspace, binary } = await fixture();

  await Bun.write(
    binary,
    '#!/bin/sh\ncat > /dev/null\nprintf "The VM is not running\\n" >&2\nexit 2\n',
  );

  const { api, printed } = apiFor(workspace, workspace);

  const tool = createSandboxedCodingTools({
    confinement: createConfinement('/memory'),
    prepareWorkspace: prepareWorkspaceExecution,
  }).tools!.find((tool) => tool.name === 'bash')!;

  const result = await tool.execute(
    { command: 'touch host-fallback' } as never,
    api,
    BACKGROUND_CONTEXT,
  );

  expect(result.structuredOutput).toMatchObject({ exitCode: 2 });
  expect(printed.join('')).toContain('VM is not running');
  expect(await Bun.file(join(workspace, 'host-fallback')).exists()).toBe(false);
});

test('cancelling bash cancels the managed exec invocation through its existing execution environment', async () => {
  const { workspace, binary, record } = await fixture();

  await Bun.write(binary, `#!/bin/sh\ncat > ${singleQuote(record)}\nexec sleep 30\n`);

  const { api } = apiFor(workspace, workspace);
  const { context, cancel } = withCancel(BACKGROUND_CONTEXT);

  const tool = createSandboxedCodingTools({
    confinement: createConfinement('/memory'),
    prepareWorkspace: prepareWorkspaceExecution,
  }).tools!.find((tool) => tool.name === 'bash')!;

  const running = tool
    .execute({ command: 'sleep 30' } as never, api, context)
    .catch((error: unknown) => error);

  try {
    await eventually(() => Bun.file(record).exists());
  } finally {
    cancel();
  }

  expect(await running).toMatchObject({ code: 'aborted' });
});

test("the owner's own visor, whatever its file is called, runs managed commands on the host", async () => {
  const { workspace, binary } = await fixture();
  const { api } = apiFor(workspace, workspace);
  const command = `${singleQuote(binary)} managed status`;
  const execution: BashExecution = { command, cwd: workspace, env: {}, inheritEnv: true };

  await prepareWorkspaceExecution(execution, api, BACKGROUND_CONTEXT);

  expect(execution.command).toBe(command);
});

test('a chat in its project directory runs its commands in its VM, and Git on the host', async () => {
  const { root, workspace, record } = await fixture();

  const api = {
    conversationId: 'child',
    snapshot: async (doc: unknown) => {
      if (doc === ParentDoc) return { owner: 'primary' };

      return doc === ItemDoc ? { item: { workspaceRuntime: 'vm', vm: workspace } } : undefined;
    },
  } as unknown as ToolExecutionApi;

  const prepared = async (command: string, cwd: string) => {
    const execution: BashExecution = { command, cwd, env: {}, inheritEnv: true };

    await prepareWorkspaceExecution(execution, api, BACKGROUND_CONTEXT);

    return execution.command;
  };

  const command = await prepared('bun test', join(workspace, 'src'));

  await Bun.spawn(['sh', '-c', command], { stdout: 'ignore', stderr: 'ignore' }).exited;

  expect(await Bun.file(record).json()).toMatchObject({
    folder: workspace,
    cwd: join(await realpath(workspace), 'src'),
    argv: ['bash', '-lc', 'bun test'],
  });
  expect(await prepared('git status', workspace)).toBe('git status');
  expect(await prepared('ls', root)).toBe('ls');
  await expect(prepared('git status && bun test', workspace)).rejects.toThrow(
    'separate shell calls',
  );
  await expect(prepared("printf 'x' >> ~/.zshrc; git status", workspace)).rejects.toThrow(
    'separate shell calls',
  );
});
