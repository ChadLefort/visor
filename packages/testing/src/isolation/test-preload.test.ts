import { expect, test } from 'bun:test';
import { dirname, join, relative, resolve } from 'node:path';

import * as z from 'zod/mini';

const root = join(import.meta.dir, '../../../..');
const GUARD = 'packages/testing/src/isolation/test-preload.fixture.ts';
const APP_SETUP = 'apps/app/src/test-setup.ts';

const PackageSchema = z.object({ workspaces: z.array(z.string()) });
const BunfigSchema = z.object({ test: z.object({ preload: z.array(z.string()) }) });

const { workspaces } = PackageSchema.parse(await Bun.file(join(root, 'package.json')).json());

const workspaceDirectories = await Promise.all(
  workspaces.map((pattern) =>
    Array.fromAsync(new Bun.Glob(`${pattern}/package.json`).scan({ cwd: root }), dirname),
  ),
);

// oxlint-disable-next-line visor/comments -- a run without the guard deletes real settings
// Bun reads bunfig.toml only from the directory it runs in, so each place someone runs `bun test`
// from needs its own. Without it tests skip the guard and run against the real home directory: on
// 2026-11-11 a run like that deleted the real ~/.claude and ~/.codex. tooling isn't a workspace, but
// holds the repository's own tests.
const directories = ['.', 'tooling', ...workspaceDirectories.flat()];

test.each(directories)('%s preloads the test guard', async (directory) => {
  const bunfig = BunfigSchema.parse(
    Bun.TOML.parse(await Bun.file(join(root, directory, 'bunfig.toml')).text()),
  );

  const preloads = bunfig.test.preload.map((path) =>
    relative(root, resolve(root, directory, path)),
  );

  expect([[GUARD], [APP_SETUP]]).toContainEqual(preloads);
});
