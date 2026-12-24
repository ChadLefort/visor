import { appendFile, chmod, copyFile, mkdir, readdir, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';

type Run = {
  databaseId: number;
  headBranch: string;
  status: string;
  conclusion: string | null;
  url: string;
};

export type FakeGithub = {
  tagCommit: string;
  release?: { isDraft: boolean; latest?: boolean };
  runs: Run[];
  /** How the run ends once it's watched. A success drafts the release from `built`. */
  ends: string;
  /** An upload that arrives with other bytes. */
  garbles?: string;
};

const places = (root: string) => ({
  state: join(root, 'state.json'),
  calls: join(root, 'calls.log'),
  assets: join(root, 'assets'),
  built: join(root, 'built'),
});

/** A `gh` that keeps one repository's release in a directory. */
export const fakeGh = async (root: string, state: FakeGithub) => {
  const { state: statePath, calls, assets, built } = places(root);
  const program = join(root, 'gh');

  await mkdir(assets, { recursive: true });
  await mkdir(built, { recursive: true });
  await Bun.write(statePath, JSON.stringify(state));
  await Bun.write(calls, '');
  await Bun.write(
    program,
    `#!/bin/sh\nexec '${process.execPath}' --no-env-file '${import.meta.path}' '${root}' "$@"\n`,
  );
  await chmod(program, 0o755);

  return {
    program,
    assets,
    built,
    state: async (): Promise<FakeGithub> => Bun.file(statePath).json(),
    change: (changed: Partial<FakeGithub>) =>
      Bun.write(statePath, JSON.stringify({ ...state, ...changed })),
    calls: async () => (await Bun.file(calls).text()).split('\n').filter(Boolean),
  };
};

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const valuesOf = (args: readonly string[], flag: string) =>
  args.flatMap((arg, index) => (args[index - 1] === flag ? [arg] : []));

const digest = async (path: string) =>
  `sha256:${new Bun.CryptoHasher('sha256').update(await Bun.file(path).bytes()).digest('hex')}`;

const answer = async (root: string, args: string[]) => {
  const { state: statePath, calls, assets, built } = places(root);
  const state: FakeGithub = await Bun.file(statePath).json();
  const command = args.slice(0, 2).join(' ');

  await appendFile(calls, `${command}\n`);

  if (args[0] === 'api') {
    console.log(args[1]?.includes('/commits/tags/') ? state.tagCommit : 'true');

    return;
  }

  if (command === 'run list') {
    console.log(JSON.stringify(state.runs));

    return;
  }

  if (command === 'run watch') {
    const runs = state.runs.map((run) => ({ ...run, status: 'completed', conclusion: state.ends }));

    if (state.ends === 'success') {
      for (const name of await readdir(built))
        await copyFile(join(built, name), join(assets, name));
    }

    await Bun.write(
      statePath,
      JSON.stringify({
        ...state,
        runs,
        ...(state.ends === 'success' ? { release: { isDraft: true } } : {}),
      }),
    );

    return;
  }

  if (!state.release) return fail('release not found');

  if (command === 'release view') {
    const names = await readdir(assets);

    const held = await Promise.all(
      names.map(async (name) => ({ name, digest: await digest(join(assets, name)) })),
    );

    console.log(
      JSON.stringify({ ...state.release, url: 'https://github.test/draft', assets: held }),
    );
  } else if (command === 'release download') {
    const [into = ''] = valuesOf(args, '--dir');

    for (const name of valuesOf(args, '--pattern')) {
      await rm(join(into, name), { force: true });
      await copyFile(join(assets, name), join(into, name));
    }
  } else if (command === 'release upload') {
    for (const path of args.slice(3, args.indexOf('--repo'))) {
      const name = basename(path);

      if (name === state.garbles) await Bun.write(join(assets, name), 'garbled');
      else await copyFile(path, join(assets, name));
    }
  } else if (command === 'release edit') {
    const release = { isDraft: !args.includes('--draft=false'), latest: args.includes('--latest') };

    await Bun.write(statePath, JSON.stringify({ ...state, release }));
  } else fail(`Unknown command: ${args.join(' ')}`);
};

if (import.meta.main) {
  const [root = '', ...args] = process.argv.slice(2);

  await answer(root, args);
}
