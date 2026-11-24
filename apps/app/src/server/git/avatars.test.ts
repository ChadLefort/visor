import { afterEach, beforeAll, expect, setSystemTime, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createAuthFixture } from '@/server/auth/auth.fixture';
import { createMemorySecretRows, createSecretRows } from '@/server/database/secret-rows';
import type { GithubFetch } from '@/server/github/rest';
import type { RemoteImage } from '@/server/images/remote-image';

import { AVATAR_KEY, noreplyKey } from './avatar-keys';
import { createAvatarRows, createMemoryAvatarRows } from './avatar-rows';
import { createAvatars } from './avatars';
import noreplies from './noreply.fixtures.json';
import { gitAt, IDENTITY, makeRepo, removeRepos } from './repo.fixture';
import { gitIn } from './run';

const secret = () => createMemorySecretRows()('git-avatars');

const WEEK = 7 * 24 * 60 * 60 * 1000;

const cleanups: (() => Promise<void>)[] = [];

beforeAll(() => {
  Object.assign(process.env, IDENTITY);
});

afterEach(async () => {
  setSystemTime();

  for (const close of cleanups.splice(0).reverse()) await close();

  await removeRepos();
});

test.each(noreplies)('reads the picture a noreply address names: $email', ({ email, key }) => {
  expect(noreplyKey(email)).toBe(key ?? undefined);
});

test('every key a noreply address gives is one the route serves', () => {
  for (const { key } of noreplies) if (key) expect(AVATAR_KEY.test(key)).toBe(true);

  expect(AVATAR_KEY.test('../u1')).toBe(false);
  expect(AVATAR_KEY.test('u1/../../x')).toBe(false);
  expect(AVATAR_KEY.test('u0')).toBe(false);
  expect(AVATAR_KEY.test('l-Octocat')).toBe(false);
});

type Answer = { author: { login: string; avatar_url: string } | null } | 'gone';

/** GitHub's commit list for a repository, answering each commit as `answers` say, and noting each ask. */
const fakeGithub = (answers: Record<string, Answer>, asked: string[] = []) => {
  const github: GithubFetch = async (path) => {
    const [, repository = '', sha = ''] =
      /^repos\/([^/]+\/[^/]+)\/commits\?sha=(\w+)&per_page=1$/.exec(path) ?? [];

    const answer = answers[sha];

    asked.push(`${repository}@${sha}`);

    if (!answer) throw new Error('GitHub is unreachable');

    return answer === 'gone'
      ? new Response('{}', { status: 422 })
      : Response.json([{ sha, author: answer.author }]);
  };

  return { github, asked };
};

const setup = async (options: { remote?: string } = {}) => {
  const { path } = await makeRepo();

  if (options.remote) gitAt(path, 'remote', 'add', 'origin', options.remote);

  const folder = await mkdtemp(join(tmpdir(), 'visor-avatars-'));

  cleanups.push(() => rm(folder, { recursive: true, force: true }));

  return { git: gitIn(path), folder };
};

const SIGHTING = { name: 'Chell', email: 'chell@aperture.example', commit: 'a1' };

test('a noreply address shows its picture at once, without asking GitHub or keeping a row', async () => {
  const { git, folder } = await setup({ remote: 'https://github.com/aperture/chambers.git' });
  const { github, asked } = fakeGithub({});
  const rows = createMemoryAvatarRows();
  const avatars = createAvatars({ rows, secret: secret(), github, folder });
  const author = { name: 'Doug', email: '5002+doug@users.noreply.github.com' };

  const picture = await avatars.pictures(git, [{ ...author, commit: 'b2' }]);

  expect(picture(author)).toMatchObject({ ...author, avatar: '/api/git/avatar/u5002' });
  await avatars.idle();
  expect(asked).toEqual([]);
});

test('any other email answers at once without a picture, and has it from the next answer on', async () => {
  const { git, folder } = await setup({ remote: 'https://github.com/aperture/chambers.git' });

  const { github, asked } = fakeGithub({
    a1: {
      author: { login: 'chell', avatar_url: 'https://avatars.githubusercontent.com/u/5001?v=4' },
    },
  });

  const avatars = createAvatars({
    rows: createMemoryAvatarRows(),
    secret: secret(),
    github,
    folder,
  });

  const first = await avatars.pictures(git, [SIGHTING]);

  expect(first(SIGHTING).avatar).toBeNull();

  await avatars.idle();

  const second = await avatars.pictures(git, [SIGHTING]);

  expect(second(SIGHTING).avatar).toBe('/api/git/avatar/u5001');
  expect(asked).toEqual(['aperture/chambers@a1']);

  await avatars.pictures(git, [SIGHTING]);
  await avatars.idle();
  expect(asked).toHaveLength(1);
});

test('an email GitHub has no account for is remembered as having none, until the week is out', async () => {
  const { git, folder } = await setup({ remote: 'git@github.com:aperture/chambers.git' });
  const { github, asked } = fakeGithub({ a1: { author: null } });

  const avatars = createAvatars({
    rows: createMemoryAvatarRows(),
    secret: secret(),
    github,
    folder,
  });

  await avatars.pictures(git, [SIGHTING]);
  await avatars.idle();

  expect((await avatars.pictures(git, [SIGHTING]))(SIGHTING).avatar).toBeNull();
  await avatars.idle();
  expect(asked).toHaveLength(1);

  setSystemTime(new Date(Date.now() + WEEK + 1000));
  await avatars.pictures(git, [SIGHTING]);
  await avatars.idle();
  expect(asked).toHaveLength(2);
});

test("a commit GitHub doesn't have is asked about again after a while, not remembered as none", async () => {
  const { git, folder } = await setup({ remote: 'https://github.com/aperture/chambers.git' });
  const { github, asked } = fakeGithub({ a1: 'gone' });

  const avatars = createAvatars({
    rows: createMemoryAvatarRows(),
    secret: secret(),
    github,
    folder,
  });

  await avatars.pictures(git, [SIGHTING]);
  await avatars.idle();
  await avatars.pictures(git, [SIGHTING]);
  await avatars.idle();
  expect(asked).toHaveLength(1);

  setSystemTime(new Date(Date.now() + 11 * 60 * 1000));
  await avatars.pictures(git, [SIGHTING]);
  await avatars.idle();
  expect(asked).toHaveLength(2);
});

const batch = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    name: `Subject ${index}`,
    email: `subject${index}@aperture.example`,
    commit: `c${index}`,
  }));

test('GitHub being unreachable stops a batch of lookups, since it is no better for the rest', async () => {
  const { git, folder } = await setup({ remote: 'https://github.com/aperture/chambers.git' });
  const { github, asked } = fakeGithub({});

  const avatars = createAvatars({
    rows: createMemoryAvatarRows(),
    secret: secret(),
    github,
    folder,
  });

  await avatars.pictures(git, batch(12));
  await avatars.idle();

  expect(asked.length).toBeGreaterThan(0);
  expect(asked.length).toBeLessThan(12);
});

test('GitHub refusing a read holds every lookup back for a while, whichever request asks', async () => {
  const { git, folder } = await setup({ remote: 'https://github.com/aperture/chambers.git' });
  const asked: string[] = [];

  const github: GithubFetch = async (path) => {
    asked.push(path);

    return new Response('{}', { status: 429 });
  };

  const avatars = createAvatars({
    rows: createMemoryAvatarRows(),
    secret: secret(),
    github,
    folder,
  });

  await avatars.pictures(git, batch(12));
  await avatars.idle();
  expect(asked.length).toBeLessThanOrEqual(3);

  const refused = asked.length;

  const others = batch(24)
    .slice(12)
    .map((one) => ({ ...one, email: `other-${one.email}` }));

  await avatars.pictures(git, others);
  await avatars.idle();
  expect(asked).toHaveLength(refused);

  setSystemTime(new Date(Date.now() + 11 * 60 * 1000));
  await avatars.pictures(git, others);
  await avatars.idle();
  expect(asked.length).toBeGreaterThan(refused);
});

test('lookups from every request together run only a few at a time', async () => {
  const { git, folder } = await setup({ remote: 'https://github.com/aperture/chambers.git' });
  let active = 0;
  let most = 0;

  const github: GithubFetch = async () => {
    active++;
    most = Math.max(most, active);
    await Bun.sleep(10);
    active--;

    return Response.json([{ author: null }]);
  };

  const avatars = createAvatars({
    rows: createMemoryAvatarRows(),
    secret: secret(),
    github,
    folder,
  });

  await Promise.all(
    [0, 1, 2, 3].map((page) =>
      avatars.pictures(
        git,
        batch(8).map((one) => ({ ...one, email: `${page}${one.email}` })),
      ),
    ),
  );
  await avatars.idle();

  expect(most).toBe(3);
});

test("an author is looked up by their oldest commit in the page, and by another when GitHub can't say about it", async () => {
  const { git, folder } = await setup({ remote: 'https://github.com/aperture/chambers.git' });

  const { github, asked } = fakeGithub({
    old: {
      author: { login: 'chell', avatar_url: 'https://avatars.githubusercontent.com/u/5001?v=4' },
    },
    middle: 'gone',
    new: 'gone',
  });

  const avatars = createAvatars({
    rows: createMemoryAvatarRows(),
    secret: secret(),
    github,
    folder,
  });

  // A page lists the newest first; the newest, unpushed ones are what GitHub doesn't have.
  const page = ['new', 'middle', 'old'].map((commit) => ({ ...SIGHTING, commit }));

  await avatars.pictures(git, page);
  await avatars.idle();

  expect(asked).toEqual(['aperture/chambers@old']);
  expect((await avatars.pictures(git, page))(SIGHTING).avatar).toBe('/api/git/avatar/u5001');

  const other = { ...SIGHTING, email: 'doug@aperture.example' };

  const second = fakeGithub({
    old: 'gone',
    middle: {
      author: { login: 'doug', avatar_url: 'https://avatars.githubusercontent.com/u/5002?v=4' },
    },
  });

  const again = createAvatars({
    rows: createMemoryAvatarRows(),
    secret: secret(),
    github: second.github,
    folder,
  });

  await again.pictures(
    git,
    ['new', 'middle', 'old'].map((commit) => ({ ...other, commit })),
  );
  await again.idle();
  expect(second.asked).toEqual(['aperture/chambers@old', 'aperture/chambers@middle']);
});

test('a checkout whose origin is not on GitHub never asks it', async () => {
  const { git, folder } = await setup({ remote: 'https://git.example.com/aperture/chambers.git' });
  const { github, asked } = fakeGithub({});

  const avatars = createAvatars({
    rows: createMemoryAvatarRows(),
    secret: secret(),
    github,
    folder,
  });

  await avatars.pictures(git, [SIGHTING]);
  await avatars.idle();

  expect(asked).toEqual([]);
});

// Pictures are kept as files, so a week passes on their modification time.
const ageImages = async (folder: string) => {
  const old = new Date(Date.now() - WEEK - 1000);

  for (const name of await readdir(folder)) await utimes(join(folder, name), old, old);
};

const PNG: RemoteImage = { bytes: new Uint8Array([137, 80, 78, 71]).buffer, type: 'image/png' };

const imageFetches = (images: (RemoteImage | undefined)[]) => {
  const urls: string[] = [];

  const loadImage = async (url: string) => {
    urls.push(url);

    return images[urls.length - 1];
  };

  return { urls, loadImage };
};

test("serves a picture from GitHub's avatar host once, then from disk until the week is out", async () => {
  const { folder } = await setup();
  const { urls, loadImage } = imageFetches([PNG, { ...PNG, type: 'image/jpeg' }]);
  const { github } = fakeGithub({});

  const avatars = createAvatars({
    rows: createMemoryAvatarRows(),
    secret: secret(),
    github,
    folder,
    loadImage,
  });

  expect(await avatars.image('u5001')).toEqual(PNG);
  expect(await avatars.image('u5001')).toEqual(PNG);
  expect(urls).toEqual(['https://avatars.githubusercontent.com/u/5001?s=64']);

  await ageImages(folder);

  expect((await avatars.image('u5001'))?.type).toBe('image/jpeg');
  // The picture's new type replaces the old file rather than being shadowed by it.
  expect((await avatars.image('u5001'))?.type).toBe('image/jpeg');
  expect(urls).toHaveLength(2);
});

test('a login with no account id is fetched by its login, and a failed refresh keeps the old picture', async () => {
  const { folder } = await setup();
  const { urls, loadImage } = imageFetches([PNG, undefined]);
  const { github } = fakeGithub({});

  const avatars = createAvatars({
    rows: createMemoryAvatarRows(),
    secret: secret(),
    github,
    folder,
    loadImage,
  });

  expect(await avatars.image('l-octocat')).toEqual(PNG);
  expect(urls).toEqual(['https://avatars.githubusercontent.com/octocat?s=64']);

  await ageImages(folder);

  expect(await avatars.image('l-octocat')).toEqual(PNG);
});

test('a picture GitHub does not have, or that is not a PNG, JPEG or WebP, is not served', async () => {
  const { folder } = await setup();
  const { github } = fakeGithub({});

  const avatars = createAvatars({
    rows: createMemoryAvatarRows(),
    secret: secret(),
    github,
    folder,
    ...imageFetches([
      undefined,
      { bytes: PNG.bytes, type: 'application/pdf' },
      { bytes: PNG.bytes, type: 'image/svg+xml' },
      { bytes: PNG.bytes, type: 'image/gif' },
      { bytes: PNG.bytes, type: 'image/webp' },
    ]),
  });

  expect(await avatars.image('u1')).toBeUndefined();
  expect(await avatars.image('u2')).toBeUndefined();
  expect(await avatars.image('u3')).toBeUndefined();
  expect(await avatars.image('u4')).toBeUndefined();
  expect((await avatars.image('u5'))?.type).toBe('image/webp');
});

test('a picture GitHub failed to give is not asked for again with every request, stale or missing', async () => {
  const { folder } = await setup();
  const { urls, loadImage } = imageFetches([PNG, undefined, undefined]);
  const { github } = fakeGithub({});

  const avatars = createAvatars({
    rows: createMemoryAvatarRows(),
    secret: secret(),
    github,
    folder,
    loadImage,
  });

  await avatars.image('u5001');
  await ageImages(folder);

  // The week-old picture is served while GitHub is down, and GitHub is left alone for a while.
  expect(await avatars.image('u5001')).toEqual(PNG);
  expect(await avatars.image('u5001')).toEqual(PNG);
  expect(urls).toHaveLength(2);

  // A key GitHub has nothing for is remembered as having none.
  expect(await avatars.image('u9')).toBeUndefined();
  expect(await avatars.image('u9')).toBeUndefined();
  expect(urls).toHaveLength(3);

  setSystemTime(new Date(Date.now() + 11 * 60 * 1000));
  expect(await avatars.image('u9')).toBeUndefined();
  expect(urls).toHaveLength(4);
});

test('keeps what GitHub said about an email in the database, by its hash, never the email', async () => {
  const fixture = await createAuthFixture();

  cleanups.push(fixture.close);

  const { git, folder } = await setup({ remote: 'https://github.com/aperture/chambers.git' });

  const { github } = fakeGithub({
    a1: {
      author: { login: 'chell', avatar_url: 'https://avatars.githubusercontent.com/u/5001?v=4' },
    },
  });

  const deps = {
    rows: createAvatarRows(fixture.store),
    secret: createSecretRows(fixture.store)('git-avatars'),
    github,
    folder,
  };

  const avatars = createAvatars(deps);

  await avatars.pictures(git, [SIGHTING]);
  await avatars.idle();

  const stored = fixture.store.connection.query('select * from durable_git_avatar').all();

  expect(stored).toHaveLength(1);
  expect(Object.keys(stored[0] ?? {})).toEqual(['email_hash', 'key', 'checked_at']);
  expect(JSON.stringify(stored)).not.toMatch(/chell|aperture/i);

  // Not the plain hash of the email, which a list of guessed emails could be checked against.
  const hash = (stored[0] as { email_hash: string }).email_hash;

  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  expect(hash).not.toBe(createHash('sha256').update(SIGHTING.email).digest('hex'));

  // The profile keeps its secret, so a restarted app finds the same rows.
  const restarted = createAvatars(deps);

  expect((await restarted.pictures(git, [SIGHTING]))(SIGHTING).avatar).toBe(
    '/api/git/avatar/u5001',
  );
});

test('keeps rows by hash: written, replaced and read back', async () => {
  const fixture = await createAuthFixture();

  cleanups.push(fixture.close);

  const rows = createAvatarRows(fixture.store);
  const checkedAt = new Date('2026-11-22T16:00:00Z');

  expect(await rows.read(['abc'])).toEqual([]);
  expect(await rows.read([])).toEqual([]);

  await rows.write({ emailHash: 'abc', key: 'u5001', checkedAt });
  await rows.write({ emailHash: 'def', key: null, checkedAt });
  await rows.write({ emailHash: 'abc', key: 'u5002', checkedAt });

  expect(await rows.read(['abc', 'def', 'ghi'])).toEqual([
    { emailHash: 'abc', key: 'u5002', checkedAt },
    { emailHash: 'def', key: null, checkedAt },
  ]);
});
