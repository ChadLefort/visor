import { afterEach, expect, it, setSystemTime, spyOn } from 'bun:test';
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { configure, getConfig } from '@logtape/logtape';
import type { LogRecord } from '@logtape/logtape';
import { eventually } from '@visor/testing/eventually.fixture';

import * as empties from '../files/empty-directories';
import { writeCodeFile } from '../files/files';
import { grepFiles, restartable, waitUntilShown, watchIndex, WatchStopped } from './code-index';
import { fakeCodeIndexes } from './code-index.fixture';
import { createCodeFinders } from './finders';

const cleanups: (() => void)[] = [];

const { open } = fakeCodeIndexes();

afterEach(() => {
  for (const close of cleanups.splice(0)) close();
});

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
    cwd,
  });

const repository = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-code-'));
  const outside = await mkdtemp(join(tmpdir(), 'visor-outside-'));

  await mkdir(join(root, 'src'));
  await writeFile(join(root, '.gitignore'), '.env\n');
  await writeFile(join(root, '.env'), 'SECRET=1\n');
  await writeFile(join(root, 'src/app.ts'), 'export const café = "naïve";\n');
  await writeFile(join(root, 'src/blob.bin'), new Uint8Array([0, 1, 2]));
  await writeFile(join(outside, 'private.txt'), 'outside\n');
  await symlink(join(outside, 'private.txt'), join(root, 'src/link.txt'));
  cleanups.push(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });
  git(root, 'init', '-q');
  git(root, 'add', '.gitignore', 'src/app.ts', 'src/blob.bin');
  git(root, 'commit', '-qm', 'init');
  await writeFile(join(root, 'src/new.ts'), 'export const fresh = true;\n');

  return root;
};

it('lists and reads only indexed files, and reports matches by character', async () => {
  const root = await repository();
  const finders = createCodeFinders({ open, now: () => 1_000_000 });

  cleanups.push(finders.close);

  const tree = await finders.tree(root);

  expect(tree.files).toContainEqual({ path: 'src/app.ts' });
  expect(tree.files).toContainEqual({ path: 'src/new.ts', status: 'untracked' });
  expect(tree.files.map((file) => file.path)).not.toContain('.env');
  expect(tree.files.map((file) => file.path)).not.toContain('src/link.txt');

  setSystemTime(new Date(Date.now() + 60_000));

  try {
    expect((await finders.tree(root)).files).toBe(tree.files);
  } finally {
    setSystemTime();
  }

  expect(await finders.read(root, 'src/app.ts')).toMatchObject({
    text: expect.stringContaining('café'),
  });
  expect(await finders.read(root, 'src/blob.bin')).toMatchObject({
    unavailable: expect.any(String),
  });

  for (const path of ['.env', 'src/link.txt', '../outside', join(root, 'src/app.ts')]) {
    await expect(finders.read(root, path)).rejects.toThrow('not in this directory');
  }

  expect((await finders.files(root, 'ap.ts', 5)).files[0]?.path).toBe('src/app.ts');

  const found = await finders.grep(root, 'naïve', 'plain', 5);
  const [match] = found.lines;

  expect(match?.text.slice(...(match.ranges[0] ?? [0, 0]))).toBe('naïve');
  expect(found.stoppedEarly).toBe(false);

  expect(await finders.grep(root, 'export', 'plain', 1)).toMatchObject({ stoppedEarly: true });
});

it('reads a file written before the watcher said, as an agent links to one it just wrote', async () => {
  const root = await repository();
  const finders = createCodeFinders({ open });

  cleanups.push(finders.close);
  await finders.tree(root);
  await writeFile(join(root, 'src/written.ts'), 'export const just = 1;\n');

  expect(await finders.read(root, 'src/written.ts')).toMatchObject({
    text: expect.stringContaining('just'),
  });
});

it("never lists, finds, searches or reads what a directory's link to another directory holds", async () => {
  const root = await repository();
  const outside = await mkdtemp(join(tmpdir(), 'visor-linked-folder-'));

  cleanups.push(() => rmSync(outside, { recursive: true, force: true }));
  await writeFile(join(outside, 'marker.txt'), 'LINKED_MARKER\n');
  await symlink(outside, join(root, 'src/vendor'));

  const finders = createCodeFinders({ open });

  cleanups.push(finders.close);

  const paths = (await finders.tree(root)).files.map(({ path }) => path);

  expect(paths.filter((path) => path.includes('marker'))).toEqual([]);
  expect((await finders.files(root, 'marker', 20)).files).toEqual([]);
  expect((await finders.grep(root, 'LINKED_MARKER', 'plain', 20)).lines).toEqual([]);
  await expect(finders.read(root, 'src/vendor/marker.txt')).rejects.toThrow(
    'not in this directory',
  );
});

it('narrows a grep by case and whole words, as FFF and its regex can', async () => {
  const root = await repository();

  await mkdir(join(root, 'src/deep'));
  await writeFile(join(root, 'src/words.ts'), 'alpha Alpha alphabet a.b axb\n');
  await writeFile(join(root, 'src/words.test.ts'), 'alpha\n');
  await writeFile(join(root, 'src/deep/more.tsx'), 'alpha\n');
  await writeFile(join(root, 'notes.md'), 'alpha\n');

  const finders = createCodeFinders({ open });

  cleanups.push(() => finders.close());

  const marked = async (query: string, options = {}, mode: 'plain' | 'regex' = 'plain') => {
    const { lines } = await finders.grep(root, query, mode, 50, options);
    const line = lines.find(({ path }) => path === 'src/words.ts');

    return line?.ranges.map((range) => line.text.slice(...range));
  };

  expect(await marked('alpha')).toEqual(['alpha', 'Alpha', 'alpha']);
  expect(await marked('alpha', { matchCase: true })).toEqual(['alpha', 'alpha']);
  expect(await marked('alpha', { wholeWord: true })).toEqual(['alpha', 'Alpha']);
  expect(await marked('alpha', { wholeWord: true, matchCase: true })).toEqual(['alpha']);

  expect(await marked('a.b', { wholeWord: true })).toEqual(['a.b']);
  expect(await marked('a.b', { wholeWord: true }, 'regex')).toEqual(['a.b', 'axb']);
  expect(await marked('alpha|axb', { wholeWord: true }, 'regex')).toEqual([
    'alpha',
    'Alpha',
    'axb',
  ]);
});

it('narrows a grep to paths, with directories, globs and exclusions', async () => {
  const root = await repository();

  await mkdir(join(root, 'src/deep'));
  await writeFile(join(root, 'src/words.ts'), 'alpha\n');
  await writeFile(join(root, 'src/words.test.ts'), 'alpha\n');
  await writeFile(join(root, 'src/deep/more.tsx'), 'alpha\n');
  await writeFile(join(root, 'notes.md'), 'alpha\n');

  const finders = createCodeFinders({ open });

  cleanups.push(() => finders.close());

  const paths = async (filter: string) => {
    const { lines } = await finders.grep(root, 'alpha', 'plain', 50, { paths: filter });

    return lines.map(({ path }) => path).toSorted();
  };

  const code = ['src/deep/more.tsx', 'src/words.test.ts', 'src/words.ts'];

  expect(await paths('src/deep/, notes.md')).toEqual(['notes.md', 'src/deep/more.tsx']);
  expect(await paths('src/deep/ *.{md,json}')).toEqual(['notes.md', 'src/deep/more.tsx']);
  expect(await paths('src/**, *.md, !*.test.ts')).toEqual([
    'notes.md',
    'src/deep/more.tsx',
    'src/words.ts',
  ]);
  expect(await paths('src/**')).toEqual(code);
  expect(await paths('src/')).toEqual(code);
  expect(await paths('src')).toEqual(code);
  expect(await paths('./src/')).toEqual(code);
  expect(await paths('!*.test.ts')).toEqual(['notes.md', 'src/deep/more.tsx', 'src/words.ts']);
  expect(await paths('src/**, !*.test.ts')).toEqual(['src/deep/more.tsx', 'src/words.ts']);
  expect(await paths('src/** !src/deep')).toEqual(['src/words.test.ts', 'src/words.ts']);
  expect(await paths('*.{md,tsx}')).toEqual(['notes.md', 'src/deep/more.tsx']);
  expect(await paths('src/words.ts')).toEqual(['src/words.ts']);
  expect(await paths('words.ts')).toEqual(['src/words.ts']);
  expect(await paths('!words.ts, src/**')).toEqual(['src/deep/more.tsx', 'src/words.test.ts']);
});

it('finds everything in a file a replace just made longer', async () => {
  const root = await repository();
  const text = 'word\n'.repeat(200);

  await writeFile(join(root, 'many.txt'), text);

  const finders = createCodeFinders({ open });

  cleanups.push(() => finders.close());

  expect((await finders.grep(root, 'word', 'plain', 500)).lines).toHaveLength(200);

  const { revision } = (await finders.read(root, 'many.txt')) as { revision: string };

  await finders.replace(root, [
    {
      path: 'many.txt',
      revision,
      edits: [{ from: 0, to: 4, text: 'longer text at the start of the file, '.repeat(20) }],
    },
  ]);

  expect((await finders.grep(root, 'word', 'plain', 500)).lines).toHaveLength(199);
});

it('asks for a rescan again until one has started, as FFF skips it while others are busy', async () => {
  let asked = 0;

  const finder = {
    scanFiles: () => {
      asked += 1;

      return { ok: true as const, value: undefined };
    },
    isScanning: () => asked >= 3,
    waitForScan: async () => ({ ok: true as const, value: true }),
  };

  await waitUntilShown({ finder: finder as never, closed: () => true, restart: async () => {} });
  expect(asked).toBe(3);
});

const restartingFinder = () => {
  const state = { reindexed: 0, watching: 0, started: 0, scanned: () => {} };

  const finder = {
    reindex: () => {
      state.reindexed += 1;

      return { ok: true as const, value: undefined };
    },
    waitForScan: () =>
      new Promise<{ ok: true; value: boolean }>((resolve) => {
        state.scanned = () => resolve({ ok: true, value: true });
      }),
  };

  const watch = () => {
    state.watching += 1;
    state.started += 1;

    return () => {
      state.watching -= 1;
    };
  };

  return { state, index: restartable(finder, '/code', watch) };
};

it('runs one restart at a time, and never listens again once closed mid-restart', async () => {
  const { state, index } = restartingFinder();

  const first = index.restart(1000);
  const second = index.restart(1000);

  expect(state).toMatchObject({ reindexed: 1, watching: 0 });
  state.scanned();
  await Promise.all([first, second]);
  expect(state).toMatchObject({ reindexed: 1, watching: 1, started: 2 });

  const third = index.restart(1000);

  index.close();
  state.scanned();
  await third;
  expect(state).toMatchObject({ reindexed: 2, watching: 0, started: 2 });

  await index.restart(1000);
  expect(state).toMatchObject({ reindexed: 2, watching: 0 });
});

it("walks no Git status for a plain save while a page follows the directory's changes", async () => {
  const root = await repository();
  const indexes = fakeCodeIndexes();
  let clock = 1_000_000;
  const finders = createCodeFinders({ open: indexes.open, now: () => clock });

  cleanups.push(finders.close);
  await finders.tree(root);

  const fake = indexes.of(root);
  const walks = spyOn(fake.index, 'refreshGitStatus');

  const save = async () => {
    clock += 10_000;
    await fake.send([{ kind: 'modified', path: join(fake.root, 'src/app.ts') }]);
    await finders.tree(root);
  };

  const watch = await finders.changes(root);
  const stop = watch({ change: () => {}, ended: () => {} });

  await save();
  expect(walks).not.toHaveBeenCalled();

  stop();
  await save();
  expect(walks).toHaveBeenCalledTimes(1);
});

it('greps on in turns past a search that stopped early, so other work gets in between', async () => {
  const root = await repository();
  const finders = createCodeFinders({ open });

  cleanups.push(finders.close);

  const index = await finders.finder(root);
  const events: string[] = [];

  setImmediate(() => events.push('other work'));

  const { items, nextCursor } = await grepFiles(
    {
      grep: (pattern, options) => {
        events.push('grep');

        return index.grep(pattern, { ...options, pageSize: 1 });
      },
    },
    'export',
    { pageSize: 5, timeBudgetMs: 2000 },
  );

  expect(events.slice(0, 3)).toEqual(['grep', 'other work', 'grep']);
  expect(items.map((match) => match.relativePath).toSorted()).toEqual(['src/app.ts', 'src/new.ts']);
  expect(nextCursor).toBeNull();
});

it('says it stopped when one file goes past the page', async () => {
  const root = await repository();

  await writeFile(join(root, 'many.txt'), 'word\n'.repeat(20));

  const finders = createCodeFinders({ open });

  cleanups.push(() => finders.close());

  const found = await finders.grep(root, 'word', 'plain', 5);

  expect(found.lines).toHaveLength(5);
  expect(found.stoppedEarly).toBe(true);
});

it('closes the least recently used index past its limit', async () => {
  const first = await repository();
  const finders = createCodeFinders({ open });

  cleanups.push(finders.close);

  const opened = await finders.finder(first);

  for (let others = 0; others < 20 && !opened.isDestroyed; others++) {
    await finders.finder(await repository());
  }

  expect(opened.isDestroyed).toBe(true);
  expect((await finders.finder(first)).isDestroyed).toBe(false);
});

it('indexes a directory afresh once it is renamed away and a symlink takes its place', async () => {
  const [root, other] = await Promise.all([repository(), repository()]);
  const finders = createCodeFinders({ open });

  cleanups.push(finders.close, () => rmSync(`${root}-old`, { recursive: true, force: true }));
  await writeFile(join(root, 'notes.txt'), 'listed\n');
  await writeFile(join(other, '.gitignore'), '.env\nnotes.txt\n');
  await writeFile(join(other, 'notes.txt'), 'private\n');
  expect((await finders.tree(root)).files).toContainEqual({
    path: 'notes.txt',
    status: 'untracked',
  });

  await rename(root, `${root}-old`);
  await symlink(other, root);

  await expect(finders.read(root, 'notes.txt')).rejects.toThrow('Git ignores');
  expect((await finders.tree(root)).files.map(({ path }) => path)).not.toContain('notes.txt');
});

const opened = async () => {
  const root = await repository();
  const finders = createCodeFinders({ open });

  cleanups.push(() => finders.close());

  const read = async (path: string) => {
    const file = await finders.read(root, path);

    if (!('text' in file)) throw new Error(`${path} isn't text`);

    return file;
  };

  return { root, finders, read };
};

it('saving replaces a listed file and hands back its new revision', async () => {
  const { root, finders, read } = await opened();
  const { revision } = await read('src/app.ts');
  const saved = await finders.save(root, { path: 'src/app.ts', text: 'edited\n', revision });

  expect(saved.text).toBe('edited\n');
  expect(saved.revision).not.toBe(revision);
  expect(readFileSync(join(root, 'src/app.ts'), 'utf8')).toBe('edited\n');
  expect((await read('src/app.ts')).revision).toBe(saved.revision);
  expect(readdirSync(join(root, 'src')).filter((name) => name.includes('.pi-'))).toEqual([]);
});

it('refuses to overwrite a change it never saw, until told to', async () => {
  const { root, finders, read } = await opened();
  const { revision } = await read('src/app.ts');

  await writeFile(join(root, 'src/app.ts'), 'from an agent\n');
  await expect(
    finders.save(root, { path: 'src/app.ts', text: 'mine\n', revision }),
  ).rejects.toThrow('changed on disk');
  expect(readFileSync(join(root, 'src/app.ts'), 'utf8')).toBe('from an agent\n');
  await finders.save(root, { path: 'src/app.ts', text: 'mine\n' });
  expect(readFileSync(join(root, 'src/app.ts'), 'utf8')).toBe('mine\n');
});

it('only saves what the Code view could show', async () => {
  const { root, finders } = await opened();
  const save = (path: string) => finders.save(root, { path, text: 'nope\n' });

  await expect(save('.env')).rejects.toThrow('Git ignores it');
  await expect(save('src/missing.ts')).rejects.toThrow('Git ignores it');
  await expect(save('../outside.txt')).rejects.toThrow();
  await expect(save('src/blob.bin')).rejects.toThrow('not UTF-8');
  expect(readFileSync(join(root, '.env'), 'utf8')).toBe('SECRET=1\n');
});

it('never writes through a symlink out of the directory', async () => {
  const { root } = await opened();

  await expect(writeCodeFile(root, { path: 'src/link.txt', text: 'nope\n' })).rejects.toThrow(
    'link to another file',
  );
});

it('refuses to save through a link, even to a file inside the directory', async () => {
  const { root } = await opened();
  const secret = join(root, '.env');
  const swapped = join(root, 'src/swapped.ts');

  await writeFile(secret, 'TOKEN=keep\n');
  await writeFile(swapped, 'first\n');
  await rm(swapped);
  await symlink(secret, swapped);

  await expect(writeCodeFile(root, { path: 'src/swapped.ts', text: 'gotcha\n' })).rejects.toThrow(
    'link to another file',
  );
  expect(readFileSync(secret, 'utf8')).toBe('TOKEN=keep\n');
});

it('lets only one of two saves from the same revision through', async () => {
  const { root } = await opened();
  const path = 'src/raced.ts';

  await writeFile(join(root, path), 'start\n');

  const { revision } = await writeCodeFile(root, { path, text: 'base\n' });

  const results = await Promise.allSettled([
    writeCodeFile(root, { path, text: 'one\n', revision }),
    writeCodeFile(root, { path, text: 'two\n', revision }),
  ]);

  const landed = results.findIndex(({ status }) => status === 'fulfilled');

  expect(results.filter(({ status }) => status === 'rejected')).toHaveLength(1);
  expect(readFileSync(join(root, path), 'utf8')).toBe(['one\n', 'two\n'][landed]);
});

it('a save whose file changes while formatting stops rather than overwriting it', async () => {
  const { root } = await opened();
  const path = 'src/formatted.ts';

  await writeFile(join(root, path), 'start\n');

  const { revision } = await writeCodeFile(root, { path, text: 'base\n' });
  const formatting = Promise.withResolvers<void>();
  const formatted = Promise.withResolvers<void>();

  const saving = writeCodeFile(
    root,
    { path, text: 'mine\n', revision, format: true },
    async (_directory, _path, text) => {
      formatting.resolve();
      await formatted.promise;

      return text;
    },
  );

  await formatting.promise;
  await writeFile(join(root, path), 'from the agent\n');
  formatted.resolve();

  await expect(saving).rejects.toThrow('changed on disk');
  expect(readFileSync(join(root, path), 'utf8')).toBe('from the agent\n');
});

it('a failed save doesn’t hold up the next one', async () => {
  const { root } = await opened();
  const path = 'src/after.ts';

  await writeFile(join(root, path), 'start\n');
  await expect(writeCodeFile(root, { path, text: 'x\n', revision: 'old' })).rejects.toThrow(
    'changed on disk',
  );
  await writeCodeFile(root, { path, text: 'fine\n' });
  expect(readFileSync(join(root, path), 'utf8')).toBe('fine\n');
});

it('refuses a read-only file rather than replacing it', async () => {
  const { root } = await opened();
  const locked = join(root, 'src/locked.txt');

  await writeFile(locked, 'hi\n');
  await chmod(locked, 0o444);
  await expect(writeCodeFile(root, { path: 'src/locked.txt', text: 'bye\n' })).rejects.toThrow(
    'read-only',
  );
  expect(readFileSync(locked, 'utf8')).toBe('hi\n');
});

it('keeps a mode the umask would have taken away', async () => {
  const { root } = await opened();
  const shared = join(root, 'src/shared.txt');

  await writeFile(shared, 'hi\n');
  await chmod(shared, 0o664);
  await writeCodeFile(root, { path: 'src/shared.txt', text: 'bye\n' });
  expect(statSync(shared).mode & 0o777).toBe(0o664);
});

it('keeps a file’s mode and byte order mark, and refuses what it would corrupt', async () => {
  const { root } = await opened();
  const script = join(root, 'src/run.sh');
  const marked = join(root, 'src/marked.txt');
  const latin = join(root, 'src/latin.txt');

  await writeFile(script, 'echo hi\n', { mode: 0o755 });
  await writeFile(marked, new Uint8Array([0xef, 0xbb, 0xbf, 0x61]));
  await writeFile(latin, new Uint8Array([0x63, 0x61, 0x66, 0xe9]));

  await writeCodeFile(root, { path: 'src/run.sh', text: 'echo bye\n' });
  await writeCodeFile(root, { path: 'src/marked.txt', text: 'b' });

  expect(statSync(script).mode & 0o777).toBe(0o755);
  expect([...readFileSync(marked)]).toEqual([0xef, 0xbb, 0xbf, 0x62]);
  await expect(writeCodeFile(root, { path: 'src/latin.txt', text: 'x' })).rejects.toThrow(
    'not UTF-8',
  );
  expect([...readFileSync(latin)]).toEqual([0x63, 0x61, 0x66, 0xe9]);
  await expect(
    writeCodeFile(root, { path: 'src/run.sh', text: 'x'.repeat(2 * 1024 * 1024 + 1) }),
  ).rejects.toThrow('up to 2 MB');
  expect(readFileSync(script, 'utf8')).toBe('echo bye\n');
});

it('lists what it just made or moved at once, and only touches what it lists', async () => {
  const root = await repository();
  const finders = createCodeFinders({ open });

  cleanups.push(finders.close);
  await finders.tree(root);

  await finders.create(root, 'src/made/here.ts');
  expect(await finders.read(root, 'src/made/here.ts')).toMatchObject({ text: '' });

  await finders.move(root, 'src/made', 'src/moved');
  expect(await finders.read(root, 'src/moved/here.ts')).toMatchObject({ text: '' });
  expect((await finders.tree(root)).files.map(({ path }) => path)).not.toContain(
    'src/made/here.ts',
  );

  await expect(finders.move(root, '.env', 'env.txt')).rejects.toThrow('Git ignores');
  await expect(finders.trash(root, '.env')).rejects.toThrow('Git ignores');
  await expect(finders.trash(root, 'src/link.txt')).rejects.toThrow('Git ignores');
  expect(readFileSync(join(root, '.env'), 'utf8')).toBe('SECRET=1\n');
});

const scanProgress = (isScanning: boolean) => ({
  ok: true as const,
  value: { scannedFilesCount: 1, isScanning, isWatcherReady: !isScanning, isWarmupComplete: true },
});

const comingUp = () => {
  const state = { up: false, scanning: false, asked: 0 };

  const finder = {
    watch: () => {
      state.asked += 1;

      return state.up
        ? { ok: true as const, value: () => {} }
        : { ok: false as const, error: 'watcher not ready' };
    },
    getScanProgress: () => scanProgress(state.scanning),
  };

  return { state, finder };
};

const captureWatchLogs = async () => {
  const logging = getConfig();
  const records: LogRecord[] = [];

  await configure({
    sinks: { capture: (record) => void records.push(record) },
    loggers: [
      { category: ['visor', 'code', 'watch'], sinks: ['capture'], lowestLevel: 'warning' },
      { category: ['logtape', 'meta'], lowestLevel: 'warning' },
    ],
    reset: true,
  });
  cleanups.push(() => {
    if (logging) void configure({ ...logging, reset: true });
  });

  return records;
};

it('says when it gives up on a watcher, rather than going quiet', async () => {
  const records = await captureWatchLogs();
  const { state, finder } = comingUp();
  const { ready } = watchIndex(finder, '/fixture/repo', () => {}, { retry: 1, tries: 4 });

  await expect(ready).rejects.toThrow('Visor could not watch this directory for changes.');
  expect(state.asked).toBe(4);
  expect(records.map(({ level, properties }) => [level, properties])).toEqual([
    ['error', { folder: '/fixture/repo', tries: 4, error: 'watcher not ready' }],
  ]);
});

it('hears what happened while its watcher was coming up as a rescan', async () => {
  const heard: unknown[] = [];
  const { state, finder } = comingUp();

  const started = watchIndex(finder, '/fixture/repo', (events) => heard.push(...events), {
    retry: 1,
    tries: 1000,
  });

  await eventually(() => state.asked > 2);
  state.up = true;
  await started.ready;
  expect(heard).toEqual([{ kind: 'rescan', path: '/fixture/repo' }]);
});

it('never refuses a watcher while the first scan is still running', async () => {
  const { state, finder } = comingUp();

  state.scanning = true;

  const { ready } = watchIndex(finder, '/fixture/repo', () => {}, { retry: 1, tries: 2 });

  await eventually(() => state.asked > 20);
  state.scanning = false;
  state.up = true;
  await ready;
});

it('answers a wait that a stop cuts short, rather than leaving it hanging', async () => {
  const { finder } = comingUp();
  const started = watchIndex(finder, '/fixture/repo', () => {}, { retry: 1, tries: 1000 });

  started.stop();
  await expect(started.ready).rejects.toBeInstanceOf(WatchStopped);
});

it('starts afresh on the next ask once it gave up on a watcher', async () => {
  const root = await repository();
  const indexes = fakeCodeIndexes({ up: false });
  const finders = createCodeFinders({ timing: { retry: 1, tries: 3 }, open: indexes.open });

  cleanups.push(finders.close);

  const refused = await finders.finder(root);

  await expect(finders.changes(root)).rejects.toThrow(
    'Visor could not watch this directory for changes.',
  );

  // The first index may give up before this ask reaches it, and the ask then opens one that gives
  // up in turn, so it's every index so far that gave up.
  const gaveUp = indexes.opened.map((fake) => fake.index);

  indexes.letUp();
  expect(await finders.changes(root)).toBeFunction();

  const fresh = await finders.finder(root);

  expect(gaveUp).toContain(refused);
  expect(gaveUp.every((index) => index.isDestroyed)).toBe(true);
  expect(gaveUp).not.toContain(fresh);
  expect(
    indexes.opened.filter((fake) => !fake.index.isDestroyed).map((fake) => fake.index),
  ).toEqual([fresh]);
});

it('lets two asks wait on one slow watcher and answers both from the same index', async () => {
  const root = await repository();
  const indexes = fakeCodeIndexes({ up: false });
  const finders = createCodeFinders({ timing: { retry: 5, tries: 100_000 }, open: indexes.open });

  cleanups.push(finders.close);

  const finder = await finders.finder(root);
  const asks = [finders.changes(root), finders.changes(root)];

  await eventually(() => indexes.of(root).refused > 0);
  indexes.letUp();
  expect(await Promise.all(asks)).toEqual([expect.any(Function), expect.any(Function)]);
  expect(await finders.finder(root)).toBe(finder);
  expect(finder.isDestroyed).toBe(false);
  expect(indexes.of(root).listeners.size).toBe(1);
});

it('answers a wait that a restart cuts short once the restarted watcher is up', async () => {
  const root = await repository();
  const indexes = fakeCodeIndexes({ up: false });
  const finders = createCodeFinders({ timing: { retry: 5, tries: 100_000 }, open: indexes.open });
  const state = { reindexed: false };

  cleanups.push(finders.close);

  const finder = await finders.finder(root);
  const asked = finders.changes(root);
  const { reindex, glob } = finder;

  finder.reindex = (path) => {
    state.reindexed = true;
    indexes.letUp();

    return reindex(path);
  };
  finder.glob = (pattern, options) => {
    const found = glob(pattern, options);

    if (state.reindexed || !found.ok) return found;

    const items = found.value.items.filter((item) => item.relativePath !== 'src/made.ts');

    return { ok: true, value: { ...found.value, items } };
  };

  await finders.create(root, 'src/made.ts');
  expect(state.reindexed).toBe(true);
  expect(await asked).toBeFunction();
  expect(finder.isDestroyed).toBe(false);
});

it('leaves out what an excludes file ignores, so the tree only offers what reads allow', async () => {
  const root = await repository();
  const excludes = join(root, '.git', 'global-excludes');
  const finders = createCodeFinders({ open, now: () => 1_000_000 });

  cleanups.push(finders.close);
  await writeFile(excludes, '.pi-lens/\n');
  git(root, 'config', 'core.excludesFile', excludes);
  await mkdir(join(root, 'src/.pi-lens/cache'), { recursive: true });
  await writeFile(join(root, 'src/.pi-lens/cache/rules.json'), '{}\n');

  const paths = (await finders.tree(root)).files.map((file) => file.path);

  expect(paths).toContain('src/app.ts');
  expect(paths).not.toContain('src/.pi-lens/cache/rules.json');
});

it('searches no file that only an excludes file ignores', async () => {
  const root = await repository();
  const finders = createCodeFinders({ open, now: () => 1_000_000 });

  cleanups.push(finders.close);
  await writeFile(join(root, '.git/info/exclude'), 'notes.txt\n');
  await writeFile(join(root, 'src/notes.txt'), 'marmalade\n');
  await writeFile(join(root, 'src/jam.ts'), 'marmalade\n');

  const { lines } = await finders.grep(join(root, 'src'), 'marmalade', 'plain', 80);

  expect(lines.map((line) => line.path)).toEqual(['jam.ts']);
});

it('looks for empty directories again after a look that failed', async () => {
  const root = await repository();
  const finders = createCodeFinders({ open, now: () => 1_000_000 });

  cleanups.push(finders.close);
  await mkdir(join(root, 'empty'));

  const walk = spyOn(empties, 'findEmptyDirectories').mockRejectedValueOnce(new Error('No walk.'));

  cleanups.push(() => walk.mockRestore());

  await expect(finders.tree(root)).rejects.toThrow('No walk.');
  expect((await finders.tree(root)).folders).toEqual(['empty']);
});

it('searches no file an excludes file ignores once it appears, or once a rule for it does', async () => {
  const root = await repository();
  const src = join(root, 'src');
  const indexes = fakeCodeIndexes();
  let clock = 1_000_000;
  const finders = createCodeFinders({ open: indexes.open, now: () => clock });

  cleanups.push(finders.close);
  await writeFile(join(root, '.git/info/exclude'), 'notes.txt\n');
  await writeFile(join(root, 'src/jam.ts'), 'marmalade\n');

  const found = async () => {
    const { lines } = await finders.grep(src, 'marmalade', 'plain', 80);

    return lines.map((line) => line.path);
  };

  expect(await found()).toEqual(['jam.ts']);

  const fake = indexes.of(src);

  await writeFile(join(root, 'src/notes.txt'), 'marmalade\n');
  await fake.send([{ kind: 'created', path: join(fake.root, 'notes.txt') }]);

  expect(await found()).toEqual(['jam.ts']);
  expect((await finders.files(src, 'notes.txt', 5)).files).toEqual([]);

  await writeFile(join(root, '.git/info/exclude'), 'notes.txt\njam.ts\n');
  clock += 3000;

  expect(await found()).toEqual([]);
});

it('fills a page of matches past a file that only an excludes file ignores', async () => {
  const root = await repository();
  const src = join(root, 'src');
  const finders = createCodeFinders({ open });

  cleanups.push(finders.close);
  await writeFile(join(root, '.git/info/exclude'), 'generated.txt\n');
  await writeFile(join(root, 'src/jam.ts'), 'marmalade\n');
  await writeFile(join(root, 'src/generated.txt'), 'marmalade\n'.repeat(100));

  const { lines, stoppedEarly } = await finders.grep(src, 'marmalade', 'plain', 50);

  expect(lines.map((line) => line.path)).toEqual(['jam.ts']);
  expect(stoppedEarly).toBe(false);
});

it('keeps the empty directories it knows when a later look fails', async () => {
  const root = await repository();
  let clock = 1_000_000;
  const finders = createCodeFinders({ open, now: () => clock });

  cleanups.push(finders.close);
  await mkdir(join(root, 'empty'));
  expect((await finders.tree(root)).folders).toEqual(['empty']);

  const walk = spyOn(empties, 'findEmptyDirectories').mockRejectedValueOnce(new Error('No walk.'));

  cleanups.push(() => walk.mockRestore());
  clock += 15_000;

  expect((await finders.tree(root)).folders).toEqual(['empty']);
  expect(walk).toHaveBeenCalledTimes(1);
});
