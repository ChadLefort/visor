import { afterEach, beforeAll, expect, setSystemTime, test } from 'bun:test';
import { mkdtemp, readdir, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createAuthFixture } from '@/server/auth/auth.fixture';
import type { GithubFetch } from '@/server/github/rest';
import type { RemoteImage } from '@/server/images/remote-image';

import { AVATAR_KEY, noreplyKey } from './avatar-keys';
import { createAvatarRows, createMemoryAvatarRows } from './avatar-rows';
import { createAvatars } from './avatars';
import noreplies from './noreply.fixtures.json';
import { gitAt, IDENTITY, makeRepo, removeRepos } from './repo.fixture';
import { gitIn } from './run';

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
  const avatars = createAvatars({ rows, github, folder });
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

  const avatars = createAvatars({ rows: createMemoryAvatarRows(), github, folder });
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
  const avatars = createAvatars({ rows: createMemoryAvatarRows(), github, folder });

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
  const avatars = createAvatars({ rows: createMemoryAvatarRows(), github, folder });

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

test('GitHub being unreachable stops a batch of lookups, since it is no better for the rest', async () => {
  const { git, folder } = await setup({ remote: 'https://github.com/aperture/chambers.git' });
  const { github, asked } = fakeGithub({});
  const avatars = createAvatars({ rows: createMemoryAvatarRows(), github, folder });

  const sightings = Array.from({ length: 12 }, (_, index) => ({
    name: `Subject ${index}`,
    email: `subject${index}@aperture.example`,
    commit: `c${index}`,
  }));

  await avatars.pictures(git, sightings);
  await avatars.idle();

  expect(asked.length).toBeGreaterThan(0);
  expect(asked.length).toBeLessThan(sightings.length);
});

test('a checkout whose origin is not on GitHub never asks it', async () => {
  const { git, folder } = await setup({ remote: 'https://git.example.com/aperture/chambers.git' });
  const { github, asked } = fakeGithub({});
  const avatars = createAvatars({ rows: createMemoryAvatarRows(), github, folder });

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
  const avatars = createAvatars({ rows: createMemoryAvatarRows(), github, folder, loadImage });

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
  const avatars = createAvatars({ rows: createMemoryAvatarRows(), github, folder, loadImage });

  expect(await avatars.image('l-octocat')).toEqual(PNG);
  expect(urls).toEqual(['https://avatars.githubusercontent.com/octocat?s=64']);

  await ageImages(folder);

  expect(await avatars.image('l-octocat')).toEqual(PNG);
});

test('a picture GitHub does not have, or that is not an image type, is not served', async () => {
  const { folder } = await setup();
  const { github } = fakeGithub({});

  const avatars = createAvatars({
    rows: createMemoryAvatarRows(),
    github,
    folder,
    ...imageFetches([undefined, { bytes: PNG.bytes, type: 'application/pdf' }]),
  });

  expect(await avatars.image('u1')).toBeUndefined();
  expect(await avatars.image('u2')).toBeUndefined();
});

test('keeps what GitHub said about an email in the database, by its hash, never the email', async () => {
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
