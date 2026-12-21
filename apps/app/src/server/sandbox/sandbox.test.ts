import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';

import { createConfinement } from '~/server/files/confinement';

import { createSandboxedCodingTools } from './tools';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const setup = async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'sandbox-')));
  const vm = join(home, 'vm');
  const secret = join(home, 'secret.env');

  directories.push(home);
  await mkdir(join(vm, 'src'), { recursive: true });
  await mkdir(join(home, 'projects'), { recursive: true });
  await writeFile(secret, 'TOKEN=secret');
  await writeFile(join(vm, 'notes.md'), 'open note');
  await writeFile(join(home, 'projects', 'readme.md'), 'open project');

  return { home, vm, secret };
};

const codingTools = () =>
  createSandboxedCodingTools({ confinement: createConfinement(join(tmpdir(), 'memory')) });

const toolNamed = (name: string) => codingTools().tools!.find((tool) => tool.name === name)!;

const apiIn = (cwd: string, item: { sandboxed?: true; vm?: string } = {}, printed: string[] = []) =>
  ({
    env: new NodeExecutionEnv({ cwd }),
    conversationId: 'chat',
    snapshot: async () => ({ item }),
    output: (text: string) => printed.push(text),
    retainedOutput: () => printed.join(''),
  }) as unknown as ToolExecutionApi;

const outcome = (promise: Promise<unknown> | undefined) =>
  Promise.resolve(promise).then(
    () => 'done',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );

const edits = [{ oldText: 'open', newText: 'changed' }];

test('a sandboxed chat reads and writes in its VM folder and nowhere else, whatever the spelling', async () => {
  const { home, vm, secret } = await setup();
  const api = apiIn(vm, { sandboxed: true, vm });
  const refused = `This chat works only in its VM folder, ${vm}.`;

  expect(
    await outcome(
      toolNamed('read').execute({ path: 'notes.md' } as never, api, BACKGROUND_CONTEXT),
    ),
  ).toBe('done');
  expect(
    await outcome(
      toolNamed('write').execute(
        { path: 'src/new.ts', content: 'x' } as never,
        api,
        BACKGROUND_CONTEXT,
      ),
    ),
  ).toBe('done');
  expect(await Bun.file(join(vm, 'src', 'new.ts')).text()).toBe('x');

  for (const path of [
    '../secret.env',
    secret,
    `@${secret}`,
    `file://${secret}`,
    join(home, 'projects', 'readme.md'),
  ]) {
    for (const name of ['read', 'write', 'edit']) {
      const args = { path, content: 'x', edits };

      expect([
        path,
        name,
        await outcome(toolNamed(name).execute(args as never, api, BACKGROUND_CONTEXT)),
      ]).toEqual([path, name, refused]);
    }
  }

  expect(await Bun.file(secret).text()).toBe('TOKEN=secret');
});

test('a link in the VM folder is judged where it leads, even to a file or folder not there yet', async () => {
  const { home, vm, secret } = await setup();
  const api = apiIn(vm, { sandboxed: true, vm });
  const refused = `This chat works only in its VM folder, ${vm}.`;

  await symlink(secret, join(vm, 'innocent.md'));
  await symlink(join(home, 'planted.json'), join(vm, 'dangling'));
  await symlink(join(vm, 'dangling'), join(vm, 'twice'));
  await symlink(home, join(vm, 'up'));

  for (const path of ['innocent.md', 'dangling', 'twice', 'up/new/deeper/file.json']) {
    expect([
      path,
      await outcome(toolNamed('read').execute({ path } as never, api, BACKGROUND_CONTEXT)),
    ]).toEqual([path, refused]);
    expect([
      path,
      await outcome(
        toolNamed('write').execute({ path, content: 'x' } as never, api, BACKGROUND_CONTEXT),
      ),
    ]).toEqual([path, refused]);
  }

  expect(await Bun.file(join(home, 'planted.json')).exists()).toBe(false);
  expect(
    await outcome(
      toolNamed('write').execute(
        { path: 'new/deeper/notes.md', content: 'x' } as never,
        api,
        BACKGROUND_CONTEXT,
      ),
    ),
  ).toBe('done');
});

test('a memory review reads its memory and project checkouts, and writes nothing', async () => {
  const { home, vm } = await setup();
  const memory = join(home, 'memory');
  const project = join(home, 'projects');

  await mkdir(memory);
  await writeFile(join(memory, 'MEMORY.md'), 'remembered');

  const tools = createSandboxedCodingTools({ confinement: createConfinement(memory) }).tools!;

  const run = (name: string, args: object, readOnly: string[]) =>
    outcome(
      tools
        .find((tool) => tool.name === name)
        ?.execute(
          args as never,
          apiIn(project, { sandboxed: true, readOnly } as never),
          BACKGROUND_CONTEXT,
        ),
    );

  expect(await run('read', { path: join(memory, 'MEMORY.md') }, [])).toBe('done');
  expect(await run('read', { path: 'readme.md' }, [project])).toBe('done');
  expect(await run('read', { path: 'readme.md' }, [])).toBe(
    'A memory review reads only its memory and its project checkouts.',
  );
  expect(await run('read', { path: join(vm, 'notes.md') }, [project])).toBe(
    'A memory review reads only its memory and its project checkouts.',
  );

  for (const path of ['readme.md', join(memory, 'MEMORY.md')]) {
    expect(await run('write', { path, content: 'x' }, [project])).toBe(
      'A memory review only reads. Report what you found in your reply.',
    );
    expect(await run('edit', { path, edits }, [project])).toBe(
      'A memory review only reads. Report what you found in your reply.',
    );
  }

  expect(await Bun.file(join(memory, 'MEMORY.md')).text()).toBe('remembered');
});

test('a sandboxed chat with no VM and no review to do uses no files', async () => {
  const { vm } = await setup();
  const api = apiIn(vm, { sandboxed: true });

  expect(
    await outcome(
      toolNamed('read').execute({ path: 'notes.md' } as never, api, BACKGROUND_CONTEXT),
    ),
  ).toBe(
    "This chat runs sandboxed without a VM, so it can't use files. Ask the owner to pick a VM for its cron.",
  );
});

test('a conversation that isn’t sandboxed reads and writes anywhere, and runs commands on this machine', async () => {
  const { vm, secret } = await setup();
  const printed: string[] = [];
  const api = apiIn(vm, {}, printed);

  const read = await toolNamed('read').execute({ path: secret } as never, api, BACKGROUND_CONTEXT);

  expect(JSON.stringify(read)).toContain('TOKEN=secret');
  await toolNamed('write').execute(
    { path: '../elsewhere.md', content: 'x' } as never,
    api,
    BACKGROUND_CONTEXT,
  );
  await toolNamed('bash').execute({ command: 'echo hi' } as never, api, BACKGROUND_CONTEXT);
  expect(printed.join('')).toContain('hi');
});

// A stored, uncompressed gradient PNG, well past the size a model takes as it is.
const largePng = (size: number) => {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    const crc = Buffer.alloc(4);

    length.writeUInt32BE(data.length);
    crc.writeUInt32BE(Bun.hash.crc32(body));

    return Buffer.concat([length, body, crc]);
  };

  const header = Buffer.alloc(13);

  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);

  const rows = Buffer.alloc(size * (size * 3 + 1));

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      rows.set([x % 256, y % 256, 128], y * (size * 3 + 1) + 1 + x * 3);
    }
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 0 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

test('read shrinks an image too large to send as it is', async () => {
  const { home } = await setup();
  const path = join(home, 'projects', 'large.png');

  const read = codingTools().tools?.find((item) => item.name === 'read');

  await writeFile(path, largePng(1800));

  const api = { ...apiIn(home), agent: async () => ({}) } as unknown as ToolExecutionApi;
  const result = await read?.execute({ path } as never, api, BACKGROUND_CONTEXT);

  expect(result?.output?.some((item) => item.type === 'image')).toBe(true);
});

test('agent writes and edits work on writable files in a non-writable directory', async () => {
  const { home } = await setup();
  const directory = join(home, 'projects');
  const extension = codingTools();
  const api = apiIn(home);
  const tool = (name: string) => extension.tools!.find((tool) => tool.name === name)!;

  await chmod(directory, 0o555);

  try {
    await tool('write').execute(
      { path: 'projects/readme.md', content: 'short' } as never,
      api,
      BACKGROUND_CONTEXT,
    );
    expect(await Bun.file(join(directory, 'readme.md')).text()).toBe('short');
    await tool('edit').execute(
      { path: 'projects/readme.md', edits: [{ oldText: 'short', newText: 'edited' }] } as never,
      api,
      BACKGROUND_CONTEXT,
    );
    expect(await Bun.file(join(directory, 'readme.md')).text()).toBe('edited');
  } finally {
    await chmod(directory, 0o755);
  }
});

test('agent edits can read and save a generated fixture larger than 50 MiB', async () => {
  const { home } = await setup();
  const path = join(home, 'projects/generated.txt');
  const padding = `${'x'.repeat(1023)}\n`.repeat(51 * 1024);

  await writeFile(path, `before\n${padding}`);

  const edit = codingTools().tools!.find((tool) => tool.name === 'edit')!;

  await edit.execute(
    { path, edits: [{ oldText: 'before', newText: 'after' }] } as never,
    apiIn(home),
    BACKGROUND_CONTEXT,
  );
  expect(await Bun.file(path).text()).toBe(`after\n${padding}`);
});
