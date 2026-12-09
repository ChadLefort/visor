import { expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runStagedSpacing, runStatementSpacing } from './spacing-files';

it('checks and writes the source files Git lists, skipping ignored and generated files and symlinks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-statement-spacing-'));
  const before = 'const value = 1;\nwork(value);\n';

  try {
    const included = [
      'apps/app/src/feature.ts',
      'apps/app/src/build/tool.ts',
      'apps/app/e2e/home.e2e.ts',
      'apps/app/vite.config.ts',
      'apps/site/src/page.ts',
      'apps/push-relay/src/index.ts',
      'packages/cli-shared/src/view.tsx',
      'packages/shared/src/build/build-version.ts',
      'playwright.config.ts',
      'scripts/external.ts',
      'apps/app/src/web/feature.css',
      'apps/site/src/site.css',
    ];

    const excluded = [
      'apps/app/src/routeTree.gen.ts',
      'apps/app/src/component.gen.tsx',
      'apps/app/node_modules/package/index.ts',
      'apps/app/dist/output.ts',
      'apps/browser-extension/dist/worker.js',
      'apps/app/e2e/.build/server/server.ts',
      '.data/private.ts',
      '.env',
    ];

    Bun.spawnSync(['git', 'init', '--quiet'], { cwd: root, env: process.env });
    await writeFile(join(root, '.gitignore'), 'node_modules/\ndist/\n.build/\n.data/\n');

    for (const path of [...included, ...excluded]) {
      await mkdir(join(root, path, '..'), { recursive: true });
      await writeFile(join(root, path), path.endsWith('.css') ? '.a {\n}\n.b {\n}\n' : before);
    }

    await symlink(join(root, 'scripts'), join(root, 'apps/app/src/linked'));
    await symlink(join(root, 'scripts/external.ts'), join(root, 'apps/app/src/linked.ts'));

    expect(await runStatementSpacing(root, '--check')).toEqual(included.toSorted());
    expect(await readFile(join(root, included[0] ?? ''), 'utf8')).toBe(before);
    expect(await runStatementSpacing(root, '--write', ['apps/app/src/feature.ts'])).toHaveLength(
      included.length - 1,
    );
    expect(await runStatementSpacing(root, '--check')).toEqual(['apps/app/src/feature.ts']);
    expect(await runStatementSpacing(root, '--write')).toEqual(['apps/app/src/feature.ts']);
    expect(await runStatementSpacing(root, '--check')).toEqual([]);

    for (const path of excluded) {
      expect(await readFile(join(root, path), 'utf8')).toBe(before);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('spaces staged files and stages them again, but leaves one with unstaged changes for the owner', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-staged-spacing-'));

  const git = (...args: string[]) =>
    Bun.spawnSync(['git', ...args], { cwd: root, env: process.env });

  const unspaced = 'const a = 1;\nif (a) console.log(a);\n';

  try {
    await mkdir(join(root, 'apps/app/src'), { recursive: true });
    git('init', '--quiet');
    await writeFile(join(root, 'apps/app/src/whole.ts'), unspaced);
    await writeFile(join(root, 'apps/app/src/partial.ts'), unspaced);
    git('add', '.');
    await writeFile(join(root, 'apps/app/src/partial.ts'), `${unspaced}export {};\n`);

    const result = await runStagedSpacing(root);

    expect(result).toEqual({
      fixed: ['apps/app/src/whole.ts'],
      blocked: ['apps/app/src/partial.ts'],
    });
    expect(git('show', ':apps/app/src/whole.ts').stdout.toString()).toBe(
      'const a = 1;\n\nif (a) console.log(a);\n',
    );
    expect(await readFile(join(root, 'apps/app/src/partial.ts'), 'utf8')).toBe(
      `${unspaced}export {};\n`,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
