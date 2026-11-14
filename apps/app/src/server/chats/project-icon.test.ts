import { expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { createProjectIcons, readProjectIcon } from './project-icon';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM9sAAAAASUVORK5CYII=',
  'base64',
);

const writeIcons = async (root: string, files: Record<string, string | Buffer>) => {
  for (const [path, bytes] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), bytes);
  }

  return Object.keys(files).map((path) => ({ path }));
};

it('discovers only project favicons Git shows and falls back when none is safe', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-project-icon-'));
  const projectIcon = createProjectIcons();

  try {
    await Bun.spawn(['git', 'init', '--quiet', root]).exited;
    await mkdir(join(root, 'public'));
    await writeFile(join(root, '.gitignore'), 'favicon.ico\n');
    await writeFile(join(root, 'favicon.ico'), Buffer.from([0, 0, 1, 0, 0, 0]));
    await writeFile(join(root, 'public/favicon.png'), PNG);

    const icon = await projectIcon(root);

    expect(icon?.type).toBe('image/png');
    expect(icon?.bytes.equals(PNG)).toBe(true);
    expect(await readProjectIcon(root, [])).toBeUndefined();
    expect(await readProjectIcon(root, [{ path: '../favicon.png' }])).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('keeps only the icons of the projects asked about last', async () => {
  const [first, second] = await Promise.all([
    mkdtemp(join(tmpdir(), 'pi-project-icon-')),
    mkdtemp(join(tmpdir(), 'pi-project-icon-')),
  ]);

  const kept = createProjectIcons(2);
  const bounded = createProjectIcons(1);

  try {
    await Promise.all([first, second].map((root) => Bun.spawn(['git', 'init', '-q', root]).exited));
    expect(await kept(first)).toBeUndefined();
    expect(await bounded(first)).toBeUndefined();

    await writeIcons(first, { 'public/favicon.png': PNG });
    await kept(second);
    await bounded(second);

    expect(await kept(first)).toBeUndefined();
    expect((await bounded(first))?.type).toBe('image/png');
  } finally {
    await rm(first, { recursive: true, force: true });
    await rm(second, { recursive: true, force: true });
  }
});

it('finds a monorepo app icon without exposing ignored assets or dependencies', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-monorepo-icon-'));
  const projectIcon = createProjectIcons();

  try {
    await Bun.spawn(['git', 'init', '--quiet', root]).exited;
    await writeIcons(root, {
      '.gitignore': 'node_modules/\nbuild/\napps/ignored/\n',
      'apps/ignored/public/favicon.ico': Buffer.from([0, 0, 1, 0]),
      'apps/site/build/public/favicon.ico': Buffer.from([0, 0, 1, 0]),
      'apps/site/node_modules/vendor/public/favicon.ico': Buffer.from([0, 0, 1, 0]),
      'apps/site/public/favicon.svg': '<svg><script>alert(1)</script></svg>',
      'apps/site/public/favicon.ico': 'not an icon',
      'apps/site/public/favicon.png': '<svg><image href="https://example.com/icon"/></svg>',
      'apps/site/src/app/icon.png': PNG,
      'packages/design-system/static/favicon.gif': Buffer.from('GIF89a'),
    });

    const icon = await projectIcon(root);

    expect(icon?.type).toBe('image/png');
    expect(icon?.bytes.equals(PNG)).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it.each([
  'client/public/favicon.ico',
  'frontend/src/assets/favicon.png',
  'services/web/static/favicon.ico',
])('finds fallback layout %s without ignored assets', async (path) => {
  const root = await mkdtemp(join(tmpdir(), 'pi-fallback-icon-'));
  const projectIcon = createProjectIcons();

  try {
    await Bun.spawn(['git', 'init', '--quiet', root]).exited;
    await writeIcons(root, {
      '.gitignore': 'node_modules/\nbuild/\nignored/\n',
      'ignored/public/favicon.ico': Buffer.from([0, 0, 1, 0]),
      'client/build/public/favicon.ico': Buffer.from([0, 0, 1, 0]),
      'client/node_modules/vendor/public/favicon.ico': Buffer.from([0, 0, 1, 0]),
      [path]: PNG,
    });

    const icon = await projectIcon(root);

    expect(icon?.type).toBe('image/png');
    expect(icon?.bytes.equals(PNG)).toBe(true);
    expect(await readProjectIcon(root, [])).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('keeps root precedence and deterministically ranks apps and packages ahead of fallback layouts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-project-icon-ranking-'));

  try {
    const indexed = await writeIcons(root, {
      'client/public/favicon.ico': Buffer.concat([PNG, Buffer.from('fallback')]),
      'packages/ui/public/favicon.png': PNG,
      'apps/z-site/public/favicon.png': Buffer.concat([PNG, Buffer.from('z-site')]),
      'apps/a-site/public/favicon.png': Buffer.concat([PNG, Buffer.from('a-site')]),
      'apps/site/src/app/icon.png': Buffer.concat([PNG, Buffer.from('framework')]),
      'public/favicon.png': Buffer.concat([PNG, Buffer.from('root-public')]),
      'favicon.ico': Buffer.from([0, 0, 1, 0]),
    });

    expect((await readProjectIcon(root, indexed))?.type).toBe('image/x-icon');
    expect((await readProjectIcon(root, [...indexed].reverse()))?.type).toBe('image/x-icon');
    await rm(join(root, 'favicon.ico'));
    expect((await readProjectIcon(root, indexed))?.bytes.toString()).toEndWith('root-public');
    await rm(join(root, 'public/favicon.png'));
    expect((await readProjectIcon(root, indexed))?.bytes.toString()).toEndWith('a-site');
    expect((await readProjectIcon(root, [...indexed].reverse()))?.bytes.toString()).toEndWith(
      'a-site',
    );
    await rm(join(root, 'apps/a-site/public/favicon.png'));
    await rm(join(root, 'apps/z-site/public/favicon.png'));
    expect((await readProjectIcon(root, indexed))?.bytes.toString()).toEndWith('framework');
    await rm(join(root, 'apps/site/src/app/icon.png'));
    expect((await readProjectIcon(root, indexed))?.bytes.equals(PNG)).toBe(true);
    await rm(join(root, 'packages/ui/public/favicon.png'));
    expect((await readProjectIcon(root, indexed))?.bytes.toString()).toEndWith('fallback');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('supports nested static and asset directories and common raster formats', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-project-icon-formats-'));

  try {
    for (const [path, bytes, type] of [
      ['apps/client/web/static/icons/favicon.webp', Buffer.from('RIFF0000WEBP'), 'image/webp'],
      ['packages/site/assets/favicon.gif', Buffer.from('GIF89a'), 'image/gif'],
      ['apps/site/app/icon.jpeg', Buffer.from([255, 216, 255, 224]), 'image/jpeg'],
      ['packages/site/src/favicon.jpg', Buffer.from([255, 216, 255, 224]), 'image/jpeg'],
      ['assets/icons/favicon.png', PNG, 'image/png'],
    ] as const) {
      const indexed = await writeIcons(root, { [path]: bytes });

      expect((await readProjectIcon(root, indexed))?.type).toBe(type);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('bounds nested candidate attempts and ignores unrelated or excessively deep icons', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-project-icon-limits-'));

  try {
    const indexed = await writeIcons(root, {
      ...Object.fromEntries(
        Array.from({ length: 64 }, (_, index) => [
          `apps/site-${String(index).padStart(2, '0')}/public/favicon.png`,
          'invalid',
        ]),
      ),
      'apps/zzz/public/favicon.png': PNG,
      'docs/favicon.png': PNG,
      'frontend/a/b/c/d/e/f/public/favicon.png': PNG,
    });

    expect(await readProjectIcon(root, indexed)).toBeUndefined();
    expect(
      await readProjectIcon(
        root,
        indexed.filter((file) => !file.path.startsWith('apps/')),
      ),
    ).toBeUndefined();
    expect(
      (
        await readProjectIcon(
          root,
          indexed.filter((file) => !file.path.includes('site-00')),
        )
      )?.bytes.equals(PNG),
    ).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('refuses external symlinks, SVG, malformed, missing and oversized images', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-project-icon-boundary-'));
  const outside = await mkdtemp(join(tmpdir(), 'pi-project-icon-outside-'));

  try {
    await writeFile(join(outside, 'icon.png'), PNG);
    await symlink(join(outside, 'icon.png'), join(root, 'favicon.png'));
    expect(await readProjectIcon(root, [{ path: 'favicon.png' }])).toBeUndefined();
    await rm(join(root, 'favicon.png'));
    await writeFile(join(root, 'favicon.png'), '<svg><image href="https://example.com/a"/></svg>');
    expect(await readProjectIcon(root, [{ path: 'favicon.png' }])).toBeUndefined();
    await writeFile(join(root, 'favicon.svg'), '<svg/>');
    expect(await readProjectIcon(root, [{ path: 'favicon.svg' }])).toBeUndefined();
    await writeFile(join(root, 'favicon.png'), Buffer.concat([PNG, Buffer.alloc(256 * 1024)]));
    expect(await readProjectIcon(root, [{ path: 'favicon.png' }])).toBeUndefined();
    await rm(join(root, 'favicon.png'));
    expect(await readProjectIcon(root, [{ path: 'favicon.png' }])).toBeUndefined();
    await mkdir(join(root, 'favicon.png'));
    expect(await readProjectIcon(root, [{ path: 'favicon.png' }])).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});
