import { beforeEach, expect, it, mock, spyOn, vi } from 'bun:test';
import type { Mock } from 'bun:test';

await mock.module('./containers/container', () => ({
  containerCommand: mock(),
  containerExec: mock(),
  isContainer: mock(),
}));
await mock.module('./workspaces/worktree', () => ({ prepare: mock() }));
await mock.module('./git-dir', () => ({ findGitDir: mock() }));
await mock.module('./workspaces/services', () => ({
  phone: mock(),
  restart: mock(),
  start: mock(),
  status: mock(),
  stop: mock(),
}));

const { Readable } = await import('node:stream');

import type { ManagedProvider } from './provider';

const { ManagedError } = await import('./provider');
const { runManaged, runManagedCommand } = await import('./cli');
const { containerCommand, containerExec, isContainer } = await import('./containers/container');
const { phone, restart, start, stop } = await import('./workspaces/services');
const { prepare } = await import('./workspaces/worktree');
const { findGitDir } = await import('./git-dir');

const provider: ManagedProvider = { name: 'fixture', services: [], launches: () => [] };

const input = {
  sourceRepo: '/source',
  root: '/worktrees',
  name: 'ticket',
  branch: 'ticket',
  setupFiles: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  (isContainer as Mock<typeof isContainer>).mockResolvedValue(false);
  (findGitDir as Mock<typeof findGitDir>).mockResolvedValue('/worktrees/ticket/.git');
  (prepare as Mock<typeof prepare>).mockResolvedValue({
    workspace: '/worktrees/ticket',
    branch: 'ticket',
    baseCommit: 'base',
    copied: [],
    created: true,
  });
});

it('leaves default prepare and start on the host', async () => {
  await runManagedCommand(provider, 'prepare', input);
  await runManagedCommand(provider, 'start', { workspace: '/worktrees/ticket', services: [] });

  expect(prepare).toHaveBeenCalledWith(provider, input);
  expect(start).toHaveBeenCalled();
  expect(containerCommand).not.toHaveBeenCalled();
});

it('restarts recorded host services without preparing or starting another workspace', async () => {
  const input = { workspace: '/worktrees/ticket', services: ['web-api'] };

  await runManagedCommand(provider, 'restart', input);
  expect(restart).toHaveBeenCalledWith(provider, input);
  await runManagedCommand(provider, 'restart', { workspace: input.workspace });
  expect(restart).toHaveBeenLastCalledWith(provider, { workspace: input.workspace });
  expect(prepare).not.toHaveBeenCalled();
  expect(start).not.toHaveBeenCalled();
  expect(containerCommand).not.toHaveBeenCalled();
});

it('validates restart requests and refuses container restart before any lifecycle action', async () => {
  for (const input of [{ workspace: 'relative' }, { workspace: '/ticket', services: [] }]) {
    await expect(runManagedCommand(provider, 'restart', input)).rejects.toThrow();
  }

  (isContainer as Mock<typeof isContainer>).mockResolvedValue(true);
  await expect(
    runManagedCommand(provider, 'restart', { workspace: '/worktrees/ticket' }),
  ).rejects.toThrow('only available for host workspaces');
  expect(restart).not.toHaveBeenCalled();
  expect(stop).not.toHaveBeenCalled();
  expect(containerCommand).not.toHaveBeenCalled();
});

it('rejects unsupported container preparation without creating a worktree', async () => {
  await expect(
    runManagedCommand(provider, 'prepare', { ...input, mode: 'container' }),
  ).rejects.toThrow(
    'fixture does not support container workspaces. Prepare a host worktree instead.',
  );
  expect(prepare).not.toHaveBeenCalled();
});

it('refuses a host prepare of a container worktree with what to do instead', async () => {
  (isContainer as Mock<typeof isContainer>).mockResolvedValue(true);
  await expect(runManagedCommand(provider, 'prepare', { ...input, mode: 'host' })).rejects.toThrow(
    'Prepare it in container mode, or use another branch for a host worktree.',
  );
  expect(prepare).not.toHaveBeenCalled();
});

it('uses saved mode for lifecycle commands and rejects conflicting mode and port range', async () => {
  (isContainer as Mock<typeof isContainer>).mockResolvedValue(true);
  await runManagedCommand(provider, 'stop', { workspace: '/worktrees/ticket' });
  expect(containerCommand).toHaveBeenCalledWith(provider, '/worktrees/ticket', 'stop');
  await expect(
    runManagedCommand(provider, 'start', {
      workspace: '/worktrees/ticket',
      services: [],
      mode: 'host',
    }),
  ).rejects.toThrow(
    'This worktree was prepared in container mode, so it starts that way; omit mode or pass container.',
  );
  await expect(
    runManagedCommand(provider, 'start', {
      workspace: '/worktrees/ticket',
      services: [],
      portRange: { min: 3000, max: 3999 },
    }),
  ).rejects.toThrow('omit portRange');
  expect(start).not.toHaveBeenCalled();
});

it('routes remove to container cleanup or host stop and returns the removal result', async () => {
  expect(await runManagedCommand(provider, 'remove', { workspace: '/worktrees/ticket' })).toEqual({
    removed: true,
  });
  expect(stop).toHaveBeenCalledWith('/worktrees/ticket');
  (isContainer as Mock<typeof isContainer>).mockResolvedValue(true);
  await runManagedCommand(provider, 'remove', { workspace: '/worktrees/ticket' });
  expect(containerCommand).toHaveBeenCalledWith(provider, '/worktrees/ticket', 'remove');
});

it('supports generic dev containers without changing prepare results or saved mode', async () => {
  const generic: ManagedProvider = { ...provider, container: 'devcontainer' };

  await runManagedCommand(generic, 'prepare', { ...input, mode: 'container' });
  expect(prepare).toHaveBeenCalledWith(generic, { ...input, mode: 'container' });
  expect(containerCommand).toHaveBeenCalledWith(generic, '/worktrees/ticket', 'prepare');
  (isContainer as Mock<typeof isContainer>).mockResolvedValue(true);
  await runManagedCommand(generic, 'prepare', input);
  expect(prepare).toHaveBeenLastCalledWith(generic, { ...input, mode: 'container' });
});

it("copies the owner's setup files in container mode beside the plan's own", async () => {
  const hosted: ManagedProvider = {
    ...provider,
    container: () => ({ setupFiles: ['.devcontainer/.env.docker'] }) as never,
  };

  await runManagedCommand(hosted, 'prepare', {
    ...input,
    mode: 'container',
    setupFiles: ['.env.local', 'AGENTS.md'],
  });
  expect(prepare).toHaveBeenLastCalledWith(hosted, {
    ...input,
    mode: 'container',
    setupFiles: ['.env.local', 'AGENTS.md', '.devcontainer/.env.docker'],
  });
});

it('validates exec argv and relative cwd before executing', async () => {
  const workspace = '/worktrees/ticket';
  const argv = ['printf', '%s', 'a; $HOME'];

  await runManagedCommand(provider, 'exec', { workspace, argv, cwd: 'apps/web' });
  expect(containerExec).toHaveBeenCalledWith(provider, workspace, argv, 'apps/web');

  for (const cwd of ['/tmp', '..', '../outside', 'apps/../../outside']) {
    await expect(runManagedCommand(provider, 'exec', { workspace, argv, cwd })).rejects.toThrow();
  }

  for (const args of [[], [''], ['node', '\0']]) {
    await expect(runManagedCommand(provider, 'exec', { workspace, argv: args })).rejects.toThrow();
  }
});

const invoke = async (
  command: string,
  input: string,
  select: (repository: string) => Promise<ManagedProvider> = async () => provider,
) => {
  const stdin = Object.getOwnPropertyDescriptor(process, 'stdin');

  if (!stdin) throw new Error('Missing stdin descriptor');

  const output = spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = spyOn(process.stderr, 'write').mockReturnValue(true);

  Object.defineProperty(process, 'stdin', {
    configurable: true,
    value: Readable.from([Buffer.from(input)]),
  });

  try {
    const code = await runManaged(select, [command]);

    return {
      code,
      stdout: output.mock.calls.map(([value]) => String(value)).join(''),
      stderr: error.mock.calls.map(([value]) => String(value)).join(''),
    };
  } finally {
    Object.defineProperty(process, 'stdin', stdin);
    output.mockRestore();
    error.mockRestore();
  }
};

it('keeps JSON lifecycle envelopes and gives exec the child exit code without an envelope', async () => {
  expect(await invoke('remove', '{"workspace":"/worktrees/ticket"}')).toEqual({
    code: 0,
    stdout: '{"ok":true,"result":{"removed":true}}\n',
    stderr: '',
  });
  (containerExec as Mock<typeof containerExec>).mockResolvedValue(19);
  expect(await invoke('exec', '{"workspace":"/worktrees/ticket","argv":["false"]}')).toEqual({
    code: 19,
    stdout: '',
    stderr: '',
  });
});

it('exposes restart through the JSON command interface', async () => {
  const services = [{ service: 'web-api', port: 3000, origin: 'http://127.0.0.1:3000' }];

  (restart as Mock<typeof restart>).mockResolvedValue({ services });
  expect(
    await invoke('restart', '{"workspace":"/worktrees/ticket","services":["web-api"]}'),
  ).toEqual({
    code: 0,
    stdout: `${JSON.stringify({ ok: true, result: { services } })}\n`,
    stderr: '',
  });
  expect(restart).toHaveBeenCalledWith(provider, {
    workspace: '/worktrees/ticket',
    services: ['web-api'],
  });
});

it('picks the provider for the repository each request names', async () => {
  const other: ManagedProvider = {
    ...provider,
    services: [{ id: 'web', kind: 'client', dependencies: [], setupFiles: [] }],
  };

  const select = mock(async (repository: string) => (repository === '/source' ? other : provider));

  expect(await invoke('services', '{"sourceRepo":"/source"}', select)).toEqual({
    code: 0,
    stdout: `${JSON.stringify({ ok: true, result: other.services })}\n`,
    stderr: '',
  });
  await invoke('remove', '{"workspace":"/worktrees/ticket"}', select);
  expect(select.mock.calls).toEqual([['/source'], ['/worktrees/ticket']]);
  expect(await invoke('services', '{}', select)).toMatchObject({ code: 1 });
  expect(select).toHaveBeenCalledTimes(2);
});

it("reports the provider it picked for a repository, and whether it's the generic one", async () => {
  const claimed: ManagedProvider = { ...provider, name: 'monorepo' };

  const select = async (repository: string) =>
    repository === '/source' ? claimed : { ...provider, generic: true };

  expect(await invoke('provider', '{"sourceRepo":"/source"}', select)).toMatchObject({
    code: 0,
    stdout: '{"ok":true,"result":{"id":"monorepo","generic":false}}\n',
  });
  expect(await invoke('provider', '{"sourceRepo":"/other"}', select)).toMatchObject({
    code: 0,
    stdout: '{"ok":true,"result":{"id":"fixture","generic":true}}\n',
  });
  expect(await invoke('provider', '{"sourceRepo":"relative"}', select)).toMatchObject({ code: 1 });
});

it('reports exec protocol and runtime errors on one stderr line with exit 2', async () => {
  (containerExec as Mock<typeof containerExec>).mockRejectedValue(
    new Error('Workspace container is not running.\nStart it first.'),
  );

  const result = await invoke('exec', '{"workspace":"/worktrees/ticket","argv":["true"]}');

  expect(result).toEqual({
    code: 2,
    stdout: '',
    stderr: 'Workspace container is not running. Start it first.\n',
  });
  expect(await invoke('exec', 'not-json')).toMatchObject({ code: 2, stdout: '' });
});

it('rejects invalid hosts as ManagedError before preparing or starting anything', async () => {
  for (const host of ['', 'UPPER', 'a.b', '-bad', 'bad-', 'a'.repeat(64), null, 123]) {
    await expect(runManagedCommand(provider, 'prepare', { ...input, host })).rejects.toBeInstanceOf(
      ManagedError,
    );
    await expect(
      runManagedCommand(provider, 'start', { workspace: '/worktrees/ticket', services: [], host }),
    ).rejects.toBeInstanceOf(ManagedError);
  }

  expect(prepare).not.toHaveBeenCalled();
  expect(start).not.toHaveBeenCalled();
});

it('passes host through prepare and both launch modes without changing response envelopes', async () => {
  await runManagedCommand(provider, 'prepare', { ...input, host: 'proj-5011' });
  expect(prepare).toHaveBeenCalledWith(provider, { ...input, host: 'proj-5011' });

  const startInput = { workspace: '/worktrees/ticket', services: [], host: 'proj-5011' };

  await runManagedCommand(provider, 'start', startInput);
  expect(start).toHaveBeenCalledWith(provider, startInput);
  (isContainer as Mock<typeof isContainer>).mockResolvedValue(true);
  await runManagedCommand(provider, 'start', startInput);
  expect(containerCommand).toHaveBeenCalledWith(
    provider,
    startInput.workspace,
    'start',
    [],
    undefined,
    'proj-5011',
  );
});

it('doctor reports what a container plan needs, and container prepare refuses before creating anything', async () => {
  const checked: ManagedProvider = {
    ...provider,
    container: () =>
      ({
        compose: { services: {} },
        ports: {},
        initialize: [],
        launches: () => [],
        check: async () => ['a.yml is missing.'],
      }) as never,
  };

  expect(await runManagedCommand(checked, 'doctor', { sourceRepo: '/source' })).toEqual({
    ok: false,
    problems: ['a.yml is missing.'],
  });
  (prepare as Mock<typeof prepare>).mockClear();
  await expect(
    runManagedCommand(checked, 'prepare', { ...input, mode: 'container' }),
  ).rejects.toThrow('a.yml is missing.');
  expect(prepare).not.toHaveBeenCalled();
  expect(await runManagedCommand(provider, 'doctor', { sourceRepo: '/source' })).toEqual({
    ok: true,
    problems: [],
  });
});

it('checks the prepared branch as well as the source before any container command', async () => {
  const check = mock(async (repo: string) =>
    repo === '/source' ? [] : ['branch file is missing.'],
  );

  const checked: ManagedProvider = {
    ...provider,
    container: (repo) => ({ check: () => check(repo) }) as never,
  };

  await expect(
    runManagedCommand(checked, 'prepare', { ...input, mode: 'container' }),
  ).rejects.toThrow(
    "fixture's container plan no longer fits this repo:\n- branch file is missing.\nUpdate visor's fixture plan to match.",
  );
  expect(check.mock.calls).toEqual([['/source'], ['/worktrees/ticket']]);
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(containerCommand).not.toHaveBeenCalled();
});

it('requires a host for a new container of a provider with hosts before creating its worktree', async () => {
  const hosted: ManagedProvider = {
    ...provider,
    name: 'bookshop',
    hosts: { domain: 'example', services: {} },
    container: () => ({}) as never,
  };

  await expect(
    runManagedCommand(hosted, 'prepare', { ...input, mode: 'container' }),
  ).rejects.toThrow('requires a host');
  expect(prepare).not.toHaveBeenCalled();
  expect(containerCommand).not.toHaveBeenCalled();
});

it('starts phone mode with the exact input and rejects containers before launch', async () => {
  const input = { workspace: '/worktrees/ticket', service: 'web-client' };

  await runManagedCommand(provider, 'phone', input);
  expect(phone).toHaveBeenCalledWith(provider, input);
  (phone as Mock<typeof phone>).mockClear();
  (isContainer as Mock<typeof isContainer>).mockResolvedValue(true);
  await expect(runManagedCommand(provider, 'phone', input)).rejects.toThrow(
    "Phone mode isn't available for dev container worktrees yet.",
  );
  expect(phone).not.toHaveBeenCalled();
  expect(containerCommand).not.toHaveBeenCalled();
});

it('returns the phone result in one JSON envelope and validates its input', async () => {
  const result = { service: 'web-client', port: 3100, urls: ['http://10.0.1.2:3100'] };

  (phone as Mock<typeof phone>).mockResolvedValue(result);
  expect(await invoke('phone', '{"workspace":"/worktrees/ticket","service":"web-client"}')).toEqual(
    {
      code: 0,
      stdout: JSON.stringify({ ok: true, result }) + '\n',
      stderr: '',
    },
  );
  expect(await invoke('phone', '{"workspace":"relative","service":"web-client"}')).toMatchObject({
    code: 1,
  });
  expect(await invoke('phone', '{"workspace":"/worktrees/ticket"}')).toMatchObject({ code: 1 });
});
