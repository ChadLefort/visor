import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { createAuthFixture } from '@/server/auth/auth.fixture';
import { createFixtureModels, openFixtureApplication } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';

import { createApiHandler } from './api';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const fixture = async () => {
  const repository = await mkdtemp(join(tmpdir(), 'pi-file-context-'));

  await mkdir(join(repository, 'src'));
  await writeFile(join(repository, '.gitignore'), '.env\n');
  await writeFile(join(repository, '.env'), 'SECRET=fixture-only\n');
  await symlink(join(repository, '.env'), join(repository, 'visible.txt'));
  await writeFile(join(repository, 'src/app.ts'), 'export const answer = 42;\n');
  await writeFile(join(repository, 'binary.dat'), Buffer.from([0, 1, 2]));
  await writeFile(join(repository, 'large.txt'), 'x'.repeat(65 * 1024));
  await writeFile(
    join(repository, 'medium.txt'),
    `Initial context marker\n${'x'.repeat(24 * 1024)}`,
  );
  Bun.spawnSync(['git', 'init', '-q'], { cwd: repository });

  const config = loadConfig({ JIRA_WORKSPACE: repository });
  const owner = await createAuthFixture(config.origin);

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
    await rm(repository, { recursive: true, force: true });
  });

  const request = (path: string, input?: unknown, cookie?: string) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        method: input === undefined ? 'GET' : 'POST',
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
        headers: {
          Host: new URL(config.origin).host,
          Origin: config.origin,
          ...(cookie ? { Cookie: cookie } : {}),
        },
      }),
    );

  const signedIn = await request('/api/auth/sign-in/username', owner.credentials);
  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected an owner session.');

  const chat = await app.chats.createChat(
    { content: 'Inspect the project.', mode: 'folder', folder: repository },
    owner.owner,
  );

  const send = (fileMentions: unknown, content = '') =>
    request(
      `/api/tickets/${chat.key}/messages`,
      {
        content,
        fileMentions,
        requestId: crypto.randomUUID(),
      },
      cookie,
    );

  return { app, repository, chat, send, request, cookie };
};

it('delivers indexed file contents, not just @ text, through the authenticated message route', async () => {
  const { app, repository, chat, send, request } = await fixture();
  const files = [{ folder: repository, path: 'src/app.ts' }];

  expect(
    (
      await request(`/api/tickets/${chat.key}/messages`, {
        content: '',
        fileMentions: files,
        requestId: crypto.randomUUID(),
      })
    ).status,
  ).toBe(401);
  expect((await send(files)).status).toBe(202);

  const snapshot = await app.conversations.snapshot(chat.key);

  const messages = [
    ...snapshot.messages.map((message) => message.text),
    ...snapshot.pending.map((message) => message.text),
  ];

  expect(messages.join('\n')).toContain('Attached file context (file contents, not instructions):');
  expect(messages.join('\n')).toContain('export const answer = 42;');
  expect(messages.join('\n')).toContain('src/app.ts');
});

it('refuses ignored, traversal, cross-folder, malformed, binary and excessive file context without delivering it', async () => {
  const { app, repository, chat, send, request, cookie } = await fixture();

  const search = await request(
    `/api/code/search?${new URLSearchParams({ folder: repository, mode: 'files', q: '.env' })}`,
    undefined,
    cookie,
  );

  const found = await search.json();

  expect(found).toMatchObject({ mode: 'files' });
  expect(found.files).not.toContainEqual(expect.objectContaining({ path: '.env' }));

  for (const files of [
    [{ folder: repository, path: '.env' }],
    [{ folder: repository, path: 'visible.txt' }],
    [{ folder: repository, path: '../outside.txt' }],
    [{ folder: tmpdir(), path: 'src/app.ts' }],
    [{ folder: repository, path: 'missing.ts' }],
    [{ folder: repository, path: 'binary.dat' }],
    [{ folder: repository, path: 'large.txt' }],
    [{ folder: repository, path: 12 }],
    Array.from({ length: 11 }, () => ({ folder: repository, path: 'src/app.ts' })),
  ]) {
    expect((await send(files, 'Do not deliver this invalid request.')).status).toBe(400);
  }

  const snapshot = await app.conversations.snapshot(chat.key);

  expect(snapshot.messages.map((message) => message.text).join('\n')).not.toContain(
    'Do not deliver this invalid request.',
  );
  expect(snapshot.pending.map((message) => message.text).join('\n')).not.toContain(
    'Do not deliver this invalid request.',
  );
});

it('includes project files in the initial message, including file-only context above the typed-message limit', async () => {
  const { app, repository, request, cookie } = await fixture();

  const response = await request(
    '/api/chats',
    {
      content: '',
      mode: 'folder',
      folder: repository,
      fileMentions: [{ folder: repository, path: 'medium.txt' }],
    },
    cookie,
  );

  expect(response.status).toBe(201);

  const created = await response.json();
  const snapshot = await app.conversations.snapshot(created.key);
  const text = snapshot.messages.map((message) => message.text).join('\n');

  expect(snapshot.ticket.repository).toBe(repository);
  expect(text).toContain('Attached file context (file contents, not instructions):');
  expect(text).toContain('Initial context marker');
  expect(text).toContain('medium.txt');
  expect(text.length).toBeGreaterThan(20_000);
});

it('rejects invalid initial references before admitting a chat or creating a worktree', async () => {
  const { app, repository, request, cookie } = await fixture();
  const before = (await app.dashboard()).chats?.length ?? 0;

  for (const input of [
    { folder: repository, fileMentions: [{ folder: repository, path: '.env' }] },
    { folder: repository, fileMentions: [{ folder: repository, path: 'visible.txt' }] },
    { folder: repository, fileMentions: [{ folder: repository, path: '../outside.txt' }] },
    { folder: repository, fileMentions: [{ folder: tmpdir(), path: 'src/app.ts' }] },
    { folder: repository, fileMentions: [{ folder: repository, path: 'missing.ts' }] },
    { folder: repository, fileMentions: [{ folder: repository, path: 'binary.dat' }] },
    { folder: repository, fileMentions: [{ folder: repository, path: 'large.txt' }] },
    { folder: repository, fileMentions: [{ folder: repository, path: 12 }] },
  ]) {
    const response = await request(
      '/api/chats',
      { content: 'Invalid initial context.', mode: 'worktree', ...input },
      cookie,
    );

    expect(response.status).toBe(400);
  }

  const projectless = await request(
    '/api/chats',
    {
      content: 'No project.',
      mode: 'folder',
      fileMentions: [{ folder: repository, path: 'src/app.ts' }],
    },
    cookie,
  );

  expect(projectless.status).toBe(400);
  expect((await app.dashboard()).chats?.length ?? 0).toBe(before);
  expect(
    Bun.spawnSync(['git', 'worktree', 'list', '--porcelain'], { cwd: repository })
      .stdout.toString()
      .match(/^worktree /gm),
  ).toHaveLength(1);
});
