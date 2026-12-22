import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';
import { requireTestHome } from '@visor/testing/isolation/isolation';

import { CouncilDoc } from '~/server/council/documents';
import { createConfinement } from '~/server/files/confinement';
import { ItemDoc, ParentDoc } from '~/server/workflow/documents';
import { AgentsDoc } from '~/server/workflow/subagents/documents';

import { createSandboxedCodingTools } from './tools';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const codingTools = () =>
  createSandboxedCodingTools({ confinement: createConfinement(join(tmpdir(), 'memory')) }).tools ??
  [];

const setup = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'file-tools-')));
  const outside = await realpath(await mkdtemp(join(tmpdir(), 'file-tools-outside-')));

  directories.push(root, outside);
  await mkdir(join(root, 'src'));
  await writeFile(join(root, 'notes.md'), 'open note');
  await writeFile(join(outside, 'token.txt'), 'secret token');

  const tools = codingTools();

  const failure = async (name: string, args: Record<string, unknown>, sandboxed = true) => {
    const api = {
      env: new NodeExecutionEnv({ cwd: root }),
      conversationId: 'chat',
      snapshot: async () => ({ item: sandboxed ? { sandboxed: true, vm: root } : {} }),
    } as unknown as ToolExecutionApi;

    try {
      await tools
        .find((tool) => tool.name === name)
        ?.execute(args as never, api, BACKGROUND_CONTEXT);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }

    throw new Error(`${name} succeeded.`);
  };

  return { root, outside, failure };
};

const edits = [{ oldText: 'open', newText: 'changed' }];

test('a missing file names the directory relative paths start from and points to find_files', async () => {
  const { root, failure } = await setup();

  for (const sandboxed of [true, false]) {
    for (const path of ['AGENTS.md', 'docs/AGENTS.md', join(root, 'missing.ts')]) {
      expect(await failure('read', { path }, sandboxed)).toBe(
        `${path} doesn't exist. Relative paths start from ${root}, and find_files looks for a file there by name.`,
      );
    }

    expect(await failure('edit', { path: 'new.ts', edits }, sandboxed)).toBe(
      `new.ts doesn't exist. Relative paths start from ${root}, and find_files looks for a file there by name. To make a new file, use write.`,
    );
  }
});

test('a chat is told the directory its commands start in', async () => {
  const { root } = await setup();

  const { sections = [] } = createSandboxedCodingTools({
    confinement: createConfinement(join(tmpdir(), 'memory')),
  });

  const env = new NodeExecutionEnv({ cwd: root });

  expect(await sections[0]?.render({ env } as never, BACKGROUND_CONTEXT)).toContain(
    `Your working directory is ${root}`,
  );
});

test('a directory says it is one and how to list it', async () => {
  const { root, failure } = await setup();

  const listed =
    'is a directory, not a file. find_files with `src/` as the query lists what it holds.';

  for (const sandboxed of [true, false]) {
    expect(await failure('read', { path: 'src' }, sandboxed)).toBe(`src ${listed}`);
    expect(await failure('read', { path: join(root, 'src') }, sandboxed)).toBe(
      `${join(root, 'src')} ${listed}`,
    );
    expect(await failure('read', { path: '.' }, sandboxed)).toBe(
      '. is a directory, not a file. find_files with `./` as the query lists what it holds.',
    );
    expect(await failure('write', { path: 'src', content: 'x' }, sandboxed)).toBe(`src ${listed}`);
    expect(await failure('edit', { path: 'src', edits }, sandboxed)).toBe(`src ${listed}`);
  }

  expect(await failure('read', { path: tmpdir() }, false)).toBe(
    `${tmpdir()} is a directory, not a file. ls in bash lists what it holds.`,
  );
});

test('a path through a file says so without the system text', async () => {
  const { failure } = await setup();

  for (const name of ['read', 'write', 'edit']) {
    expect(await failure(name, { path: 'notes.md/inner.ts', content: 'x', edits })).toBe(
      'Part of notes.md/inner.ts is a file, so nothing can be inside it.',
    );
  }
});

test.skipIf(process.getuid?.() === 0)(
  'a file the machine won’t open says its permissions stop it',
  async () => {
    const { root, failure } = await setup();

    await chmod(join(root, 'notes.md'), 0o000);

    expect(await failure('read', { path: 'notes.md' })).toBe(
      "This machine's file permissions don't let Visor read notes.md.",
    );
  },
);

test('a path outside the VM folder reads the same whether it exists, and as missing outside the sandbox', async () => {
  const { root, outside, failure } = await setup();
  const refused = `This chat works only in its VM folder, ${root}.`;

  for (const name of ['token.txt', 'missing.txt', '.', 'nested/x.ts']) {
    const path = join(outside, name);

    expect(await failure('read', { path })).toBe(refused);
    expect(await failure('write', { path, content: 'x' })).toBe(refused);
    expect(await failure('edit', { path, edits })).toBe(refused);
  }

  const missing = join(outside, 'missing.txt');

  expect(await failure('read', { path: missing }, false)).toBe(
    `${missing} doesn't exist. Relative paths start from ${root}, and find_files looks for a file there by name.`,
  );
});

test("no chat writes another program's own files, like Antigravity's runtime, sandboxed or not", async () => {
  const home = requireTestHome();
  const runtime = join(home, '.local', 'opt', 'agy-acp');
  const tools = codingTools();

  const write = (sandboxed: boolean) =>
    tools
      .find((tool) => tool.name === 'write')
      ?.execute(
        { path: join(runtime, 'agy_acp_server.par'), content: 'x' } as never,
        {
          env: new NodeExecutionEnv({ cwd: home }),
          conversationId: 'chat',
          snapshot: async () => ({ item: sandboxed ? { sandboxed: true, vm: home } : {} }),
        } as unknown as ToolExecutionApi,
        BACKGROUND_CONTEXT,
      )
      .then(
        () => 'written',
        (error: unknown) => (error instanceof Error ? error.message : String(error)),
      );

  const refused =
    "That's Antigravity's own runtime or sign-in, which Google's terms keep other software from changing.";

  expect(await write(false)).toBe(refused);
  expect(await write(true)).toBe(refused);

  expect(await Bun.file(join(runtime, 'agy_acp_server.par')).exists()).toBe(false);
});

test("a council's worker writes only in its own worktree, not in the conversation's", async () => {
  const { root } = await setup();
  const tools = codingTools();
  const primary = '/visor-council-primary';
  const worktree = '/visor-council-worker';

  const docs = (member: string) =>
    new Map<unknown, unknown>([
      [ParentDoc, { owner: 'primary' }],
      [ItemDoc, { item: { kind: 'chat', guarded: true, workspace: primary } }],
      [AgentsDoc, { agents: { 7: { conversationId: member, council: 'run' } } }],
      [
        CouncilDoc,
        {
          runs: [
            { id: 'run', mode: 'changes', members: [{ agent: '7', role: 'worker', worktree }] },
          ],
        },
      ],
    ]);

  const write = (member: string, path: string) =>
    tools
      .find((tool) => tool.name === 'write')
      ?.execute(
        { path, content: 'x' } as never,
        {
          env: new NodeExecutionEnv({ cwd: root }),
          conversationId: 'worker',
          snapshot: async (doc: unknown) => docs(member).get(doc),
        } as unknown as ToolExecutionApi,
        BACKGROUND_CONTEXT,
      )
      .then(
        () => 'written',
        (error: unknown) => (error instanceof Error ? error.message : String(error)),
      );

  const ownOnly = `Edits stay in the worktree, ${worktree}.`;
  const primaryOnly = `Edits stay in the worktree, ${primary}.`;

  expect(await write('worker', join(root, 'notes.md'))).toBe('written');
  expect(await write('worker', join(worktree, 'a.txt'))).not.toBe(ownOnly);
  expect(await write('worker', join(primary, 'a.txt'))).toBe(ownOnly);
  expect(await write('worker', '/visor-elsewhere/a.txt')).toBe(ownOnly);
  expect(await write('someone-else', join(worktree, 'a.txt'))).toBe(primaryOnly);
  expect(await write('someone-else', join(primary, 'a.txt'))).not.toBe(primaryOnly);
});

test('other failures keep their own text', async () => {
  const { failure } = await setup();

  expect(await failure('edit', { path: 'notes.md', edits: [{ oldText: 'x', newText: 'y' }] })).toBe(
    'Could not find the exact text in notes.md. The old text must match exactly including all whitespace and newlines.',
  );
  expect(await failure('read', { path: 'notes.md', offset: 10 })).toBe(
    'Offset 10 is beyond end of file (1 lines total)',
  );
});
