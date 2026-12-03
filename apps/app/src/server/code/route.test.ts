import { afterEach, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  truncate,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { CodeDirectoriesSchema } from '@visor/shared/code/code';

import { createApiHandler } from '~/server/api/api';
import { createAuthFixture } from '~/server/auth/auth.fixture';
import { fakeCodeIndexes } from '~/server/code/search/code-index.fixture';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { openApplication } from '~/server/runtime/application';
import { createFixtureModels, settleChat } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createMemorySettings } from '~/server/settings/settings.fixture';

import { blameHeadLine, readHeadText } from './git';

// Nothing that would pass for text, as a picture's first bytes don't.
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x00, 0x0d]);

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const fixture = async () => {
  const repository = await realpath(await mkdtemp(join(tmpdir(), 'visor-code-http-')));

  await mkdir(join(repository, 'src'));
  await writeFile(join(repository, '.gitignore'), '.env\n*.secret.png\n');
  await writeFile(join(repository, '.env'), 'SECRET=1\n');
  await writeFile(join(repository, 'src/app.ts'), 'export const answer = 42;\n');
  await symlink(join(tmpdir(), 'outside-editor-file'), join(repository, 'src/escape.ts'));
  await writeFile(join(repository, 'logo.png'), PNG);
  await writeFile(join(repository, 'logo.svg'), '<svg><script>alert(1)</script></svg>');
  await writeFile(join(repository, 'hidden.secret.png'), PNG);
  await writeFile(join(repository, 'big.png'), new Uint8Array(21 * 1024 * 1024));
  await symlink(join(repository, 'hidden.secret.png'), join(repository, 'link.png'));
  Bun.spawnSync(['git', 'init', '-q'], { cwd: repository });

  const config = loadConfig({ JIRA_WORKSPACE: repository });
  const owner = await createAuthFixture(config.origin);

  const app = await openApplication({
    config,
    settings: createMemorySettings(config),
    secrets: createMemorySecretRows(),
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    home: dirname(repository),
    codeFinders: { open: fakeCodeIndexes().open },
  });

  await app.projects.addProject({ path: repository });

  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
    await rm(repository, { recursive: true, force: true });
  });

  const request = (path: string, cookie?: string, init: RequestInit = {}) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        ...init,
        headers: {
          Host: new URL(config.origin).host,
          Origin: config.origin,
          ...(cookie ? { Cookie: cookie } : {}),
        },
      }),
    );

  const signedIn = await request('/api/auth/sign-in', undefined, {
    method: 'POST',
    body: JSON.stringify(owner.credentials),
  });

  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected an owner session.');

  return { app, repository, request, cookie };
};

type Fixture = Awaited<ReturnType<typeof fixture>>;

const replaceFixture = async () => {
  const opened = await fixture();
  const { repository, request, cookie } = opened;

  await writeFile(join(repository, 'src/one.ts'), 'const old = 1;\n');
  await writeFile(join(repository, 'src/two.ts'), 'const old = 2;\n');
  await writeFile(join(repository, 'src/crlf.ts'), '\uFEFFconst old = 3;\r\nconst other;\r\n');
  await writeFile(join(repository, 'src/blob.bin'), new Uint8Array([0, 1, 2]));
  await writeFile(join(repository, 'src/big.txt'), 'old'.repeat(1024 * 1024));

  const send = (files: unknown, by = cookie) =>
    request('/api/code/replace', by, {
      method: 'POST',
      body: JSON.stringify({ folder: repository, files }),
    });

  const revision = async (path: string) => {
    const reply = await request(
      `/api/code/file?folder=${encodeURIComponent(repository)}&path=${encodeURIComponent(path)}`,
      cookie,
    );

    return ((await reply.json()) as { revision: string }).revision;
  };

  return { ...opened, send, revision };
};

const OLD = { from: 6, to: 9, text: 'fresh' };

it("reads a file with its colors in the theme the page names, and refuses one Visor doesn't have", async () => {
  const { repository, request, cookie } = await fixture();
  const file = `/api/code/file?folder=${encodeURIComponent(repository)}&path=src%2Fapp.ts`;

  await request('/api/code/highlight', cookie, {
    method: 'POST',
    body: JSON.stringify({
      text: 'export const answer = 42;\n',
      path: 'src/app.ts',
      theme: 'nord',
    }),
  });

  const colored = (await (await request(`${file}&theme=nord`, cookie)).json()) as {
    highlight?: { theme: string; lines: unknown[] };
  };

  expect(colored.highlight?.theme).toBe('nord');
  expect(colored.highlight?.lines).toHaveLength(2);
  expect(await (await request(file, cookie)).json()).not.toHaveProperty('highlight');
  expect((await request(`${file}&theme=neon`, cookie)).status).toBe(400);
});

it('replaces exactly what each file asks, each on its own revision', async () => {
  const { repository, send, revision } = await replaceFixture();
  const on = (path: string) => join(repository, path);

  const reply = await send([
    { path: 'src/one.ts', revision: await revision('src/one.ts'), edits: [OLD] },
    { path: 'src/two.ts', revision: 'not-what-it-is', edits: [OLD] },
    { path: 'src/crlf.ts', revision: await revision('src/crlf.ts'), edits: [OLD] },
  ]);

  expect(reply.status).toBe(200);

  const { files } = (await reply.json()) as { files: { path: string; revision: string }[] };

  expect(files).toEqual([
    { path: 'src/one.ts', ok: true, revision: expect.any(String), size: 17 },
    { path: 'src/two.ts', ok: false, reason: 'changed', message: expect.any(String) },
    { path: 'src/crlf.ts', ok: true, revision: expect.any(String), size: 35 },
  ] as never);

  expect(await readFile(on('src/one.ts'), 'utf8')).toBe('const fresh = 1;\n');
  expect(await readFile(on('src/two.ts'), 'utf8')).toBe('const old = 2;\n');
  expect(await readFile(on('src/crlf.ts'), 'utf8')).toBe(
    '\uFEFFconst fresh = 3;\r\nconst other;\r\n',
  );

  const undone = await send([
    {
      path: 'src/one.ts',
      revision: files[0]?.revision,
      edits: [{ from: 6, to: 11, text: 'old' }],
    },
  ]);

  expect(((await undone.json()) as { files: unknown[] }).files).toEqual([
    expect.objectContaining({ ok: true }),
  ]);
  expect(await readFile(on('src/one.ts'), 'utf8')).toBe('const old = 1;\n');
});

it('refuses, file by file, what any save would and the others still go', async () => {
  const { repository, send, revision } = await replaceFixture();
  const good = await revision('src/one.ts');

  const reply = await send([
    { path: '.env', revision: 'any', edits: [OLD] },
    { path: 'src/escape.ts', revision: 'any', edits: [OLD] },
    { path: '../outside.ts', revision: 'any', edits: [OLD] },
    { path: 'src/blob.bin', revision: 'any', edits: [OLD] },
    { path: 'src/big.txt', revision: 'any', edits: [OLD] },
    { path: 'src/two.ts', revision: await revision('src/two.ts'), edits: [{ ...OLD, to: 999 }] },
    { path: 'src/one.ts', revision: good, edits: [OLD] },
  ]);

  expect(reply.status).toBe(200);

  const { files } = (await reply.json()) as {
    files: { path: string; ok: boolean; message?: string }[];
  };

  expect(files.map(({ ok }) => ok)).toEqual([false, false, false, false, false, false, true]);
  expect(files[0]?.message).toContain('not in this directory');
  expect(files[3]?.message).toContain('binary');
  expect(files[4]?.message).toContain('over 2 MB');
  expect(await readFile(join(repository, '.env'), 'utf8')).toBe('SECRET=1\n');
  expect(await readFile(join(repository, 'src/two.ts'), 'utf8')).toBe('const old = 2;\n');
  expect(await readFile(join(repository, 'src/one.ts'), 'utf8')).toBe('const fresh = 1;\n');
});

it('needs a signed-in owner, a directory it names and a whole request for each file', async () => {
  const { repository, request, cookie, send, revision } = await replaceFixture();
  const current = await revision('src/one.ts');
  const file = { path: 'src/one.ts', revision: current, edits: [OLD] };
  const before = await readFile(join(repository, 'src/one.ts'), 'utf8');

  expect((await send([file], '')).status).toBe(401);

  const elsewhere = await request('/api/code/replace', cookie, {
    method: 'POST',
    body: JSON.stringify({ folder: tmpdir(), files: [file] }),
  });

  expect(elsewhere.status).toBe(400);

  for (const bad of [
    'not a list',
    [{ path: 'src/one.ts', edits: [OLD] }],
    [{ ...file, revision: '' }],
    [{ ...file, edits: [] }],
    [{ ...file, edits: [{ from: 9, to: 6, text: 'x' }] }],
    [{ ...file, edits: [{ from: -1, to: 2, text: 'x' }] }],
    [{ ...file, edits: [{ from: 1.5, to: 2, text: 'x' }] }],
    [{ ...file, edits: [{ from: 1, to: 2 }] }],
    [{ ...file, edits: [OLD, { from: 7, to: 8, text: 'overlaps' }] }],
    // What it never takes is a search to run over whatever's on disk.
    [{ path: 'src/one.ts', revision: current, query: 'old', replacement: 'fresh' }],
  ]) {
    expect((await send(bad)).status).toBe(400);
  }

  expect(await readFile(join(repository, 'src/one.ts'), 'utf8')).toBe(before);
});

it('searches by case, whole words and paths, and takes a bigger page for replacing', async () => {
  const { repository, request, cookie } = await fixture();
  const directory = encodeURIComponent(repository);

  await writeFile(join(repository, 'src/more.ts'), 'answer Answer answers\n'.repeat(100));

  const search = async (query: string) => {
    const reply = await request(`/api/code/search?folder=${directory}&mode=plain&${query}`, cookie);

    return ((await reply.json()) as { lines: { path: string; ranges: unknown[] }[] }).lines;
  };

  expect(await search('q=answer&paths=src/app.ts')).toHaveLength(1);
  expect(await search('q=answer&paths=!src/**')).toHaveLength(0);
  expect((await search('q=answer&paths=src/more.ts&many=1')).length).toBe(100);
  expect((await search('q=answer')).length).toBe(80);
  expect((await search('q=answer&paths=src/more.ts&case=1&many=1'))[0]?.ranges).toHaveLength(2);
  expect((await search('q=answer&paths=src/more.ts&word=1&many=1'))[0]?.ranges).toHaveLength(2);
  expect((await search('q=answer&paths=src/more.ts&word=1&case=1&many=1'))[0]?.ranges).toHaveLength(
    1,
  );
});

it('reads only indexed files in directories the dashboard names, for a signed-in owner', async () => {
  const { repository, request, cookie } = await fixture();
  const directory = encodeURIComponent(repository);
  const read = async (path: string) => (await request(path, cookie)).status;

  expect((await request(`/api/code/tree?folder=${directory}`)).status).toBe(401);
  expect(await (await request('/api/code/folders', cookie)).json()).toContainEqual(
    expect.objectContaining({ path: repository, terminal: expect.stringMatching(/^code-/) }),
  );

  const unknownTerminal = await request('/api/terminals/code-0000000000000000/open', cookie, {
    method: 'POST',
    body: JSON.stringify({ cols: 80, rows: 24 }),
  });

  expect(unknownTerminal.status).toBe(400);

  expect(await read(`/api/code/tree?folder=${encodeURIComponent(tmpdir())}`)).toBe(400);
  expect(await read(`/api/code/file?folder=${directory}&path=.env`)).toBe(400);
  expect(await read(`/api/code/file?folder=${directory}&path=..%2F..%2Fetc%2Fhosts`)).toBe(400);
  expect(await read(`/api/code/search?folder=${directory}&q=answer&mode=everything`)).toBe(400);
  expect(await read(`/api/code/file?folder=${directory}&path=src%2Fapp.ts`)).toBe(200);
  expect((await request(`/api/code/editor-target?folder=${directory}`)).status).toBe(401);
  expect(
    await (await request(`/api/code/editor-target?folder=${directory}`, cookie)).json(),
  ).toEqual({
    project: await realpath(repository),
  });
  expect(
    await (
      await request(`/api/code/editor-target?folder=${directory}&path=src%2Fapp.ts&line=12`, cookie)
    ).json(),
  ).toEqual({
    project: await realpath(repository),
    file: join(await realpath(repository), 'src/app.ts'),
    line: 12,
  });

  for (const suffix of [
    '&path=.env',
    '&path=..%2Fsecret',
    '&path=src%2Fescape.ts',
    '&path=src%2Fapp.ts&line=0',
    '&path=src%2Fapp.ts&line=1.5',
    '&line=2',
    '&path=src%2Fapp.ts&line=1&line=2',
  ]) {
    expect(await read(`/api/code/editor-target?folder=${directory}${suffix}`)).toBe(400);
  }

  expect(await read(`/api/code/editor-target?folder=${encodeURIComponent(tmpdir())}`)).toBe(400);

  const grep = await request(`/api/code/search?folder=${directory}&q=answer&mode=plain`, cookie);

  expect(await grep.json()).toMatchObject({
    mode: 'grep',
    lines: [{ path: 'src/app.ts', line: 1 }],
  });
});

it('saves only for a signed-in owner, and reports a file that moved on', async () => {
  const { request, repository, cookie } = await fixture();
  const directory = repository;

  const save = (body: Record<string, unknown>, session: string | undefined = cookie) =>
    request('/api/code/file', session, {
      method: 'POST',
      body: JSON.stringify({ folder: directory, path: 'src/app.ts', ...body }),
    });

  expect(
    (
      await request('/api/code/file', undefined, {
        method: 'POST',
        body: JSON.stringify({ folder: directory, path: 'src/app.ts', text: 'x' }),
      })
    ).status,
  ).toBe(401);
  expect((await save({ text: 7 })).status).toBe(400);
  expect((await save({ folder: tmpdir(), text: 'x' })).status).toBe(400);
  expect((await save({ path: '.env', text: 'x' })).status).toBe(400);
  expect((await save({ path: 'src/escape.ts', text: 'x' })).status).toBe(400);
  expect(await readFile(join(repository, '.env'), 'utf8')).toBe('SECRET=1\n');

  const opened = await (
    await request(`/api/code/file?folder=${encodeURIComponent(directory)}&path=src/app.ts`, cookie)
  ).json();

  const saved = await save({ text: 'edited\n', revision: opened.revision });

  expect(saved.status).toBe(200);
  expect(await readFile(join(repository, 'src/app.ts'), 'utf8')).toBe('edited\n');
  expect((await save({ text: 'again\n', revision: opened.revision })).status).toBe(409);
  expect(await readFile(join(repository, 'src/app.ts'), 'utf8')).toBe('edited\n');
});

it('makes and moves files for a signed-in owner, in directories the dashboard names', async () => {
  const { repository, request, cookie } = await fixture();

  const post = (path: string, input: object, session?: string) =>
    request(path, session, { method: 'POST', body: JSON.stringify(input) });

  expect((await post('/api/code/new', { folder: repository, path: 'a.ts' })).status).toBe(401);
  expect((await post('/api/code/new', { folder: tmpdir(), path: 'a.ts' }, cookie)).status).toBe(
    400,
  );
  expect((await post('/api/code/new', { folder: repository }, cookie)).status).toBe(400);

  const made = await post('/api/code/new', { folder: repository, path: 'src/a.ts' }, cookie);

  expect(await made.json()).toMatchObject({ path: 'src/a.ts', text: '' });

  const moved = await post(
    '/api/code/move',
    { folder: repository, from: 'src/a.ts', to: 'src/b.ts' },
    cookie,
  );

  expect(await moved.json()).toEqual({ ok: true });
  expect(await readFile(join(repository, 'src/b.ts'), 'utf8')).toBe('');

  const secret = await post('/api/code/trash', { folder: repository, path: '.env' }, cookie);

  expect(secret.status).toBe(400);
  expect(await readFile(join(repository, '.env'), 'utf8')).toBe('SECRET=1\n');
});

it('serves only listed pictures inside the directory, and nothing in them can run', async () => {
  const { repository, request, cookie } = await fixture();

  const image = (path: string, session?: string, directory = repository) =>
    request(`/api/code/image?${new URLSearchParams({ folder: directory, path })}`, session);

  expect((await image('logo.png')).status).toBe(401);

  const png = await image('logo.png', cookie);

  expect(png.status).toBe(200);
  expect(png.headers.get('content-type')).toBe('image/png');
  expect(new Uint8Array(await png.arrayBuffer())).toEqual(PNG);

  const svg = await image('logo.svg', cookie);

  expect(svg.status).toBe(200);
  expect(svg.headers.get('content-type')).toBe('image/svg+xml');
  expect(svg.headers.get('x-content-type-options')).toBe('nosniff');
  expect(svg.headers.get('content-security-policy')).toStartWith('sandbox;');
  expect(svg.headers.get('content-security-policy')).toContain("default-src 'none'");

  for (const path of [
    // Git ignores it, and a link can't reach it either.
    'hidden.secret.png',
    'link.png',
    'src/app.ts',
    '.env',
    '../../etc/hosts.png',
    'big.png',
  ]) {
    expect([path, (await image(path, cookie)).status]).toEqual([path, 400]);
  }

  expect((await image('logo.png', cookie, tmpdir())).status).toBe(400);
});

it('duplicates a listed file beside itself, never over what’s there', async () => {
  const { repository, request, cookie } = await fixture();

  const duplicate = (path: string, session?: string, directory = repository) =>
    request('/api/code/duplicate', session, {
      method: 'POST',
      body: JSON.stringify({ folder: directory, path }),
    });

  expect((await duplicate('src/app.ts')).status).toBe(401);
  expect((await duplicate('src/app.ts', cookie, tmpdir())).status).toBe(400);

  for (const path of ['.env', 'src/escape.ts', 'link.png', 'src', '../outside']) {
    expect([path, (await duplicate(path, cookie)).status]).toEqual([path, 400]);
  }

  expect(await (await duplicate('src/app.ts', cookie)).json()).toEqual({ path: 'src/app copy.ts' });
  await writeFile(join(repository, 'src/app copy.ts'), 'mine\n');

  expect(await (await duplicate('src/app.ts', cookie)).json()).toEqual({
    path: 'src/app copy 2.ts',
  });
  expect(await readFile(join(repository, 'src/app copy.ts'), 'utf8')).toBe('mine\n');
  expect(await readFile(join(repository, 'src/app copy 2.ts'), 'utf8')).toBe(
    'export const answer = 42;\n',
  );
});

const git = (cwd: string, ...args: string[]) => {
  const { exitCode, stderr } = Bun.spawnSync(
    ['git', '-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', ...args],
    { cwd },
  );

  if (exitCode) throw new Error(stderr.toString());
};

const commitAll = (repository: string, subject = 'Add the app') => {
  git(repository, 'add', '-A');
  git(repository, 'commit', '-q', '-m', subject);
};

it('reads HEAD and blames a line only for indexed files, for a signed-in owner', async () => {
  const { repository, request, cookie } = await fixture();
  const directory = encodeURIComponent(repository);
  const app = `folder=${directory}&path=src%2Fapp.ts`;

  commitAll(repository);

  for (const route of ['head', 'blame']) {
    const line = route === 'blame' ? '&line=1' : '';

    expect((await request(`/api/code/${route}?${app}${line}`)).status).toBe(401);

    for (const query of [
      `folder=${encodeURIComponent(tmpdir())}&path=src%2Fapp.ts`,
      `folder=${directory}&path=.env`,
      `folder=${directory}&path=..%2Fsecret`,
      `folder=${directory}&path=src%2Fescape.ts`,
      `folder=${directory}&path=--output%3Dpwned`,
      `folder=${directory}&path=src%2Fapp.ts&path=.env`,
      `folder=${directory}`,
      `path=src%2Fapp.ts`,
    ]) {
      expect((await request(`/api/code/${route}?${query}${line}`, cookie)).status).toBe(400);
    }
  }

  for (const line of ['', '0', '-1', '1.5', '1,2', '--help', '2', '1&line=2']) {
    expect((await request(`/api/code/blame?${app}&line=${line}`, cookie)).status).toBe(400);
  }

  expect((await request(`/api/code/head?${app}`, cookie, { method: 'POST' })).status).toBe(404);
});

it('answers from HEAD rather than the disk, and hands over what a commit says', async () => {
  const { repository, request, cookie } = await fixture();
  const directory = encodeURIComponent(repository);
  const read = async (path: string) => (await request(path, cookie)).json();
  const app = `folder=${directory}&path=src%2Fapp.ts`;

  commitAll(repository, '<img src=x onerror=alert(1)> Add the app');
  await writeFile(join(repository, 'src/app.ts'), 'export const answer = 43;\n');
  await writeFile(join(repository, 'src/new.ts'), 'not committed\n');

  expect(await read(`/api/code/head?${app}`)).toEqual({ text: 'export const answer = 42;\n' });
  expect(await read(`/api/code/head?folder=${directory}&path=src%2Fnew.ts`)).toEqual({
    unavailable: expect.any(String),
  });
  expect(await read(`/api/code/blame?${app}&line=1`)).toEqual({
    commit: expect.stringMatching(/^[a-f0-9]{40,64}$/),
    author: 'Ada',
    date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    subject: '<img src=x onerror=alert(1)> Add the app',
  });
});

it('never reads a path as an option, and refuses what is too big or binary in HEAD', async () => {
  const { repository, request, cookie } = await fixture();
  const directory = encodeURIComponent(repository);

  await writeFile(join(repository, '--output=pwned'), 'looks like an option\n');
  await writeFile(join(repository, 'big.txt'), 'x'.repeat(2 * 1024 * 1024 + 1));
  await writeFile(join(repository, 'image.bin'), Buffer.from([1, 0, 2]));
  commitAll(repository);

  const read = (route: string, path: string, suffix = '') =>
    request(
      `/api/code/${route}?folder=${directory}&path=${encodeURIComponent(path)}${suffix}`,
      cookie,
    );

  expect(await (await read('head', '--output=pwned')).json()).toEqual({
    text: 'looks like an option\n',
  });
  expect((await read('blame', '--output=pwned', '&line=1')).status).toBe(200);
  expect(existsSync(join(repository, 'pwned'))).toBe(false);

  expect(await (await read('head', 'big.txt')).json()).toEqual({
    unavailable: expect.stringContaining('2 MB'),
  });
  expect((await read('blame', 'big.txt', '&line=1')).status).toBe(400);
  expect(await (await read('head', 'image.bin')).json()).toEqual({
    unavailable: expect.stringContaining('binary'),
  });
});

const HOOKS = [
  'core.fsmonitor',
  'core.pager',
  'diff.external',
  'diff.hook.textconv',
  'diff.hook.command',
  'filter.hook.clean',
  'filter.hook.smudge',
  'filter.hook.process',
];

it('runs nothing a repository’s own config names', async () => {
  const { repository, request, cookie } = await fixture();
  const app = `folder=${encodeURIComponent(repository)}&path=src%2Fapp.ts`;
  const marker = join(repository, 'ran');
  const hook = join(repository, 'hook.sh');

  commitAll(repository);
  await writeFile(hook, `#!/bin/sh\ntouch "${marker}"\ncat "$@"\n`);
  await chmod(hook, 0o755);
  await writeFile(join(repository, '.gitattributes'), '* diff=hook filter=hook\n');

  for (const key of HOOKS) git(repository, 'config', key, hook);

  // It's armed: Git's own blame does run it.
  git(repository, 'blame', 'HEAD', '--', 'src/app.ts');
  expect(existsSync(marker)).toBe(true);
  await rm(marker);

  expect(await (await request(`/api/code/head?${app}`, cookie)).json()).toEqual({
    text: 'export const answer = 42;\n',
  });
  expect((await request(`/api/code/blame?${app}&line=1`, cookie)).status).toBe(200);
  expect(existsSync(marker)).toBe(false);
});

it('compares from a directory inside a repository, and from one with no Git at all', async () => {
  const { repository } = await fixture();
  const plain = await mkdtemp(join(tmpdir(), 'visor-code-no-git-'));

  cleanups.push(() => rm(plain, { recursive: true, force: true }));
  commitAll(repository);
  await writeFile(join(plain, 'notes.txt'), 'hello\n');

  expect(await readHeadText(join(repository, 'src'), 'app.ts')).toEqual({
    text: 'export const answer = 42;\n',
  });
  expect(await blameHeadLine(join(repository, 'src'), 'app.ts', 1)).toMatchObject({
    subject: 'Add the app',
  });
  expect(await readHeadText(plain, 'notes.txt')).toEqual({ unavailable: expect.any(String) });
});

const postWith = (request: Fixture['request'], cookie: string) => (path: string, body: object) =>
  request(path, cookie, { method: 'POST', body: JSON.stringify(body) });

it('lists a real empty directory, and makes one, for a signed-in owner', async () => {
  const { repository, request, cookie } = await fixture();
  const directory = encodeURIComponent(repository);
  const post = postWith(request, cookie);

  await mkdir(join(repository, 'empty'));
  await mkdir(join(repository, 'ignored.secret.png'));

  const tree = await (await request(`/api/code/tree?folder=${directory}`, cookie)).json();

  expect(tree.folders).toEqual(['empty']);

  const signedOut = await request('/api/code/new-folder', undefined, {
    method: 'POST',
    body: JSON.stringify({ folder: repository, path: 'x' }),
  });

  expect(signedOut.status).toBe(401);
  expect((await post('/api/code/new-folder', { folder: repository })).status).toBe(400);
  expect((await post('/api/code/new-folder', { folder: tmpdir(), path: 'x' })).status).toBe(400);
  expect((await post('/api/code/new-folder', { folder: repository, path: '.git/x' })).status).toBe(
    400,
  );
  expect(
    (await post('/api/code/new-folder', { folder: repository, path: 'src/made' })).status,
  ).toBe(200);
  expect(
    (await (await request(`/api/code/tree?folder=${directory}`, cookie)).json()).folders,
  ).toEqual(['empty', 'src/made']);

  const moved = await post('/api/code/move', {
    folder: repository,
    from: 'src/made',
    to: 'moved',
  });

  expect(moved.status).toBe(200);
  expect(
    (await post('/api/code/move', { folder: repository, from: 'nothing', to: 'other' })).status,
  ).toBe(400);
});

it('won’t take back what isn’t empty or listed, or restore what isn’t in the Trash', async () => {
  const { repository, request, cookie } = await fixture();
  const post = postWith(request, cookie);

  const full = await post('/api/code/trash-empty', { folder: repository, path: 'src/app.ts' });

  expect(full.status).toBe(400);
  expect(await readFile(join(repository, 'src/app.ts'), 'utf8')).toContain('answer');
  expect((await post('/api/code/trash-empty', { folder: repository, path: '.env' })).status).toBe(
    400,
  );

  const restoring = { folder: repository, path: 'gone.ts', restore: 'gone.ts' };

  expect((await post('/api/code/restore', restoring)).status).toBe(400);
  expect((await post('/api/code/restore', { folder: repository, path: 'x' })).status).toBe(400);
  expect((await post('/api/code/restore', { ...restoring, path: '.env' })).status).toBe(400);
});

it('shows a file over 2 MB read-only through its own stream, and only to the editor', async () => {
  const { repository, request, cookie } = await fixture();
  const query = `folder=${encodeURIComponent(repository)}&path=big.log`;
  const text = 'a line with “quotes” and a \\ backslash\n'.repeat(80_000);

  await writeFile(join(repository, 'big.log'), text);

  const header = await (await request(`/api/code/file?${query}`, cookie)).json();

  expect(header).toMatchObject({ path: 'big.log', largeStamp: expect.any(String) });
  expect(header.text).toBeUndefined();

  expect((await request(`/api/code/large-file?${query}`)).status).toBe(401);

  const response = await request(`/api/code/large-file?${query}`, cookie);

  expect(response.headers.get('content-type')).toBe('application/json');

  const file = await response.json();

  expect(file.text).toBe(text);
  expect(file).toMatchObject({ large: true, refused: expect.stringContaining('2 MB') });

  const save = await request('/api/code/file', cookie, {
    method: 'POST',
    body: JSON.stringify({ folder: repository, path: 'big.log', text: 'small' }),
  });

  expect(save.status).toBe(400);
  expect(await readFile(join(repository, 'big.log'), 'utf8')).toBe(text);
});

it('keeps the limits and refusals for what’s too big, binary or ignored', async () => {
  const { repository, request, cookie } = await fixture();
  const directory = encodeURIComponent(repository);

  const read = (route: string, path: string) =>
    request(`/api/code/${route}?folder=${directory}&path=${path}`, cookie);

  await writeFile(join(repository, '.gitignore'), '.env\n*.secret.png\nsecret.log\n');
  await writeFile(join(repository, 'secret.log'), 'x'.repeat(3 * 1024 * 1024));
  await writeFile(join(repository, 'huge.log'), '');
  await truncate(join(repository, 'huge.log'), 51 * 1024 * 1024);

  const blob = new Uint8Array(3 * 1024 * 1024).fill(0x41);

  blob[10] = 0;
  await writeFile(join(repository, 'blob.dat'), blob);

  // NUL past where the first look goes, in what isn't UTF-8 either.
  const late = new Uint8Array(3 * 1024 * 1024).fill(0xe9);

  late[2 * 1024 * 1024] = 0;
  await writeFile(join(repository, 'late.dat'), late);

  expect((await read('large-file', 'secret.log')).status).toBe(400);
  expect((await read('file', 'secret.log')).status).toBe(400);
  expect((await read('large-file', '..%2Fsecret')).status).toBe(400);
  expect((await read('large-file', 'src%2Fescape.ts')).status).toBe(400);
  expect(await (await read('file', 'huge.log')).json()).toEqual({
    path: 'huge.log',
    size: 51 * 1024 * 1024,
    unavailable: expect.stringContaining('over 50 MB'),
  });
  expect(await (await read('large-file', 'huge.log')).json()).toMatchObject({
    unavailable: expect.stringContaining('over 50 MB'),
  });
  expect(await (await read('file', 'blob.dat')).json()).toMatchObject({
    unavailable: expect.stringContaining('binary'),
  });
  expect(await (await read('large-file', 'late.dat')).json()).toMatchObject({
    unavailable: expect.stringContaining('binary'),
  });
});

it('reads other encodings correctly, names them, and still won’t save them', async () => {
  const { repository, request, cookie } = await fixture();
  const directory = encodeURIComponent(repository);
  const utf16 = new Uint8Array([0xff, 0xfe, 0x68, 0, 0xe9, 0]);
  const latin = new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x0a]);

  await writeFile(join(repository, 'wide.txt'), utf16);
  await writeFile(join(repository, 'latin.txt'), latin);

  // Big enough for the stream, whose chunks can split a character.
  const bigLatin = new Uint8Array(3 * 1024 * 1024).fill(0x61);

  bigLatin[0] = 0xe9;
  await writeFile(join(repository, 'big-latin.txt'), bigLatin);

  const read = async (route: string, path: string) =>
    (await request(`/api/code/${route}?folder=${directory}&path=${path}`, cookie)).json();

  expect(await read('file', 'wide.txt')).toMatchObject({
    text: 'hé',
    encoding: 'UTF-16 LE',
    refused: expect.stringContaining('not UTF-8'),
  });
  expect(await read('file', 'latin.txt')).toMatchObject({
    text: 'café\n',
    encoding: 'Windows-1252',
  });

  const big = await read('large-file', 'big-latin.txt');

  expect(big).toMatchObject({ encoding: 'Windows-1252', large: true });
  expect(big.text.slice(0, 3)).toBe('éaa');
  expect(big.refused).toContain('not UTF-8');

  const save = await request('/api/code/file', cookie, {
    method: 'POST',
    body: JSON.stringify({ folder: repository, path: 'latin.txt', text: 'over' }),
  });

  expect(save.status).toBe(400);
  expect(await save.json()).toMatchObject({ error: expect.stringContaining('not UTF-8') });
  expect(new Uint8Array(await readFile(join(repository, 'latin.txt')))).toEqual(latin);
});

it('lints only indexed files in directories the dashboard names, for a signed-in owner', async () => {
  const { repository, request, cookie } = await fixture();

  await writeFile(join(repository, 'bunfig.toml'), '[lint.rules]\nno-debugger = "error"\n');

  const lint = (body: Record<string, unknown>, session: string | undefined = cookie) =>
    request('/api/code/lint', session, {
      method: 'POST',
      body: JSON.stringify({
        folder: repository,
        path: 'src/app.ts',
        text: 'debugger;\n',
        ...body,
      }),
    });

  expect((await lint({}, '')).status).toBe(401);
  expect((await lint({ path: '.env' })).status).toBe(400);
  expect((await lint({ path: '../../etc/hosts.ts' })).status).toBe(400);
  expect((await lint({ folder: tmpdir() })).status).toBe(400);
  expect((await lint({ text: 1 })).status).toBe(400);

  const found = await lint({});

  expect(found.status).toBe(200);
  expect(await found.json()).toEqual({
    problems: [
      {
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 9 } },
        severity: 1,
        code: 'no-debugger',
        message: "Unexpected 'debugger' statement.",
      },
    ],
  });
});

it('answers what .editorconfig says about a file, and refuses anything else', async () => {
  const { repository, request, cookie } = await fixture();
  const directory = encodeURIComponent(repository);
  const route = (rest: string) => `/api/code/editorconfig?folder=${directory}${rest}`;

  await writeFile(join(repository, '.editorconfig'), '[*.ts]\nindent_size = 3\nroot = true\n');
  await writeFile(join(repository, '.gitignore'), '.env\n*.secret.png\n.editorconfig\n');
  await symlink(join(repository, '.env'), join(repository, 'src/.editorconfig'));

  expect((await request(route('&path=src%2Fapp.ts'))).status).toBe(401);

  const read = await request(route('&path=src%2Fapp.ts'), cookie);

  expect(read.status).toBe(200);
  expect(await read.json()).toEqual({ indentSize: 3, tabWidth: 3 });

  for (const refused of [
    route(''),
    route('&path=..%2Fsecret'),
    route(`&path=${encodeURIComponent(join(repository, '.env'))}`),
    route('&path=a&path=b'),
    `/api/code/editorconfig?folder=${encodeURIComponent(tmpdir())}&path=a.ts`,
  ]) {
    expect((await request(refused, cookie)).status).toBe(400);
  }

  const posted = await request(route('&path=src%2Fapp.ts'), cookie, { method: 'POST' });

  expect(posted.status).not.toBe(200);
});

it('lists a removed worktree with its main checkout and answers not-found for missing directories', async () => {
  const { app, repository, request, cookie } = await fixture();
  const sandbox = await realpath(await mkdtemp(join(tmpdir(), 'visor-removed-wt-')));
  const worktree = join(sandbox, 'custom-branch-dir');

  cleanups.push(() => rm(sandbox, { recursive: true, force: true }));
  commitAll(repository);
  await app.projects.editProject({
    path: repository,
    name: 'Bookshop',
    color: 'default',
    icon: 'auto',
  });
  git(repository, 'worktree', 'add', '-q', '-b', 'fix-nav', worktree);

  const created = await request('/api/chats', cookie, {
    method: 'POST',
    body: JSON.stringify({
      content: 'Inspect branch.',
      folder: repository,
      mode: 'worktree',
      worktree,
    }),
  });

  expect(created.status).toBe(201);

  const { key } = (await created.json()) as { key: string };

  await settleChat(app, key);
  git(repository, 'worktree', 'remove', '--force', worktree);

  const folders = CodeDirectoriesSchema.parse(
    await (await request('/api/code/folders', cookie)).json(),
  );

  expect(folders.find((entry) => entry.path === worktree)).toMatchObject({
    path: worktree,
    mainCheckout: repository,
  });
  expect(folders.find((entry) => entry.path === repository)?.mainCheckout).toBeUndefined();

  const missingWorktree = await request(
    `/api/code/tree?folder=${encodeURIComponent(worktree)}`,
    cookie,
  );

  expect(missingWorktree.status).toBe(404);
  expect(await missingWorktree.json()).toEqual({
    error: `${worktree} no longer exists.`,
    code: 'not-found',
  });

  await rm(repository, { recursive: true, force: true });

  const missingMain = await request(
    `/api/code/tree?folder=${encodeURIComponent(repository)}`,
    cookie,
  );

  expect(missingMain.status).toBe(404);
  expect(await missingMain.json()).toEqual({
    error: `${repository} no longer exists.`,
    code: 'not-found',
  });
});
