import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fakeInterval } from '~/server/interval.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createMemorySettings } from '~/server/settings/settings.fixture';

import { createReleaseCheck, releaseSource } from './check';
import { homebrewUpgrade } from './homebrew';

const closes: (() => void)[] = [];

afterEach(() => {
  for (const close of closes.splice(0)) close();
});

const release = (tag: string, extra = {}) =>
  Response.json({ tag_name: tag, draft: false, prerelease: false, ...extra });

const check = async (version: string, answer: () => Response, command?: string) => {
  const asked: Request[] = [];
  const settings = createMemorySettings(loadConfig({}));
  const github = { answer };

  const download = async (input: RequestInfo | URL, init?: RequestInit) => {
    asked.push(new Request(input instanceof Request ? input : String(input), init));

    return github.answer();
  };

  const releases = fakeInterval(
    createReleaseCheck(settings, {
      version,
      command,
      after: Promise.resolve(),
      download: Object.assign(download, { preconnect: fetch.preconnect }),
    }),
  );

  closes.push(releases.close);

  const save = async (releaseCheck: boolean | undefined) => {
    const saved = await settings.read();

    await settings.update({
      revision: saved.revision,
      settings: { ...saved.settings, releaseCheck },
    });
  };

  const nextDay = async () => {
    const answered = Promise.withResolvers<void>();
    const stop = releases.watch(answered.resolve);

    await releases.fire();
    await answered.promise;
    stop();
  };

  return { releases, asked, github, save, nextDay };
};

test('a newer release is named with its notes, asked for without saying who asks', async () => {
  const { releases, asked } = await check('0.9.0', () => release('v0.10.0'));
  let told = 0;

  releases.watch(() => told++);
  await releases.start();

  expect(releases.current()).toEqual({
    title: 'Version 0.10.0 is out',
    url: 'https://github.com/ChadLefort/visor/releases/tag/v0.10.0',
  });
  expect(told).toBeGreaterThan(0);
  expect(asked.map(({ url }) => url)).toEqual([
    'https://api.github.com/repos/ChadLefort/visor/releases/latest',
  ]);
  expect(Object.fromEntries(asked[0]?.headers ?? [])).toEqual({
    accept: 'application/vnd.github+json',
    'user-agent': 'Visor',
  });
});

test.each<[string, () => Response]>([
  ['the same version', () => release('v0.2.0')],
  ['an older version', () => release('v0.1.9')],
  ['a prerelease', () => release('v0.3.0', { prerelease: true })],
  ['a tag that is no version', () => release('v0.3.0-beta')],
  ['no release yet', () => Response.json({ message: 'Not Found' }, { status: 404 })],
  ['a rate limit', () => Response.json({ message: 'Slow down' }, { status: 403 })],
  ['another shape', () => Response.json(['v0.3.0'])],
  ['no JSON', () => new Response('<html>')],
  [
    'no connection',
    () => {
      throw new TypeError('offline');
    },
  ],
])('%s says nothing', async (_name, answer) => {
  const { releases, asked } = await check('0.2.0', answer);

  await releases.start();

  expect(asked).toHaveLength(1);
  expect(releases.current()).toBeUndefined();
});

test('it asks once a day, and keeps what it knew while GitHub is away', async () => {
  const { releases, asked, github, nextDay } = await check('0.1.0', () => release('v0.1.0'));

  await releases.start();
  github.answer = () => release('v0.2.0');
  await nextDay();
  expect(asked).toHaveLength(2);
  expect(releases.current()?.title).toBe('Version 0.2.0 is out');

  github.answer = () => new Response(null, { status: 503 });
  await nextDay();
  expect(asked).toHaveLength(3);
  expect(releases.current()?.title).toBe('Version 0.2.0 is out');
});

test('switched off it neither asks nor says anything, and back on it says what it knew', async () => {
  const { releases, asked, save } = await check('0.1.0', () => release('v0.2.0'));

  await releases.start();
  await save(false);
  expect(releases.current()).toBeUndefined();
  await releases.fire();
  expect(asked).toHaveLength(1);

  await save(undefined);
  expect(asked).toHaveLength(2);
  expect(releases.current()?.title).toBe('Version 0.2.0 is out');
});

test('only a build with a version of its own asks, and never one inside a VM', () => {
  const source = (build: string | undefined, inVm = false) =>
    releaseSource({ build, inVm }, Promise.resolve())?.version;

  expect(source('0.1.0 (abc123def)')).toBe('0.1.0');
  expect(source('0.1.0 (abc123def)', true)).toBeUndefined();
  expect(
    ['abc123def', 'abc123def-dirty', 'from source', 'unrecorded', undefined].map((build) =>
      source(build),
    ),
  ).toEqual([undefined, undefined, undefined, undefined, undefined]);
});

test('a terminal download from Homebrew names its own cask, and moves what runs to the new one', async () => {
  const prefix = await mkdtemp(join(tmpdir(), 'visor-homebrew-'));
  const program = join(prefix, 'lib/visor/bun');

  try {
    expect(homebrewUpgrade('0.1.0', { program })).toBeUndefined();

    await mkdir(join(prefix, 'Caskroom/visor-cli/0.1.0'), { recursive: true });

    expect(homebrewUpgrade('0.1.0', { program })).toBe(
      'brew upgrade --cask visor-cli && visor durable start',
    );
  } finally {
    await rm(prefix, { recursive: true, force: true });
  }
});

test('the brew command comes only with the app Homebrew installed at this version', async () => {
  const caskroom = await mkdtemp(join(tmpdir(), 'visor-caskroom-'));
  const program = '/Applications/Visor.app/Contents/MacOS/bun';

  try {
    await mkdir(join(caskroom, 'visor/0.1.0'), { recursive: true });

    expect(homebrewUpgrade('0.1.0', { program, caskroom })).toBe('brew upgrade --cask visor');
    expect(homebrewUpgrade('0.2.0', { program, caskroom })).toBeUndefined();
    expect(
      homebrewUpgrade('0.1.0', { program: '/home/owner/.local/share/visor/bun', caskroom }),
    ).toBeUndefined();
  } finally {
    await rm(caskroom, { recursive: true, force: true });
  }
});
