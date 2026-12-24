import { expect, it, setSystemTime } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { createProjectIcons } from './project-icon';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM9sAAAAASUVORK5CYII=',
  'base64',
);

const writeIcons = async (root: string, files: Record<string, string | Buffer>) => {
  for (const [path, bytes] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), bytes);
  }
};

const gitRoot = async (prefix: string) => {
  const root = await mkdtemp(join(tmpdir(), prefix));

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;

  return root;
};

const uncachedIcon = (root: string) => createProjectIcons().read(root);

it('discovers only project favicons Git shows and falls back when none is safe', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-project-icon-'));
  const { read: projectIcon } = createProjectIcons();

  try {
    await Bun.spawn(['git', 'init', '--quiet', root]).exited;
    await mkdir(join(root, 'public'));
    await writeFile(join(root, '.gitignore'), 'favicon.ico\n');
    await writeFile(join(root, 'favicon.ico'), Buffer.from([0, 0, 1, 0, 0, 0]));
    await writeFile(join(root, 'public/favicon.png'), PNG);

    const icon = await projectIcon(root);

    expect(icon?.type).toBe('image/png');
    expect(icon?.bytes.equals(PNG)).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('keeps only the icons of the projects asked about last', async () => {
  const [first, second] = await Promise.all([
    mkdtemp(join(tmpdir(), 'pi-project-icon-')),
    mkdtemp(join(tmpdir(), 'pi-project-icon-')),
  ]);

  const { read: kept } = createProjectIcons(2);
  const { read: bounded } = createProjectIcons(1);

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

it('answers with the last known icon while an old one is read again', async () => {
  const root = await gitRoot('pi-project-icon-known-');
  const { read, lastKnown } = createProjectIcons();

  try {
    await writeIcons(root, { 'public/favicon.png': PNG });

    expect((await lastKnown(root))?.type).toBe('image/png');

    await rm(join(root, 'public/favicon.png'));
    setSystemTime(new Date(Date.now() + 10 * 60_000));

    expect((await lastKnown(root))?.type).toBe('image/png');
    expect(await read(root)).toBeUndefined();
    expect(await lastKnown(root)).toBeUndefined();
  } finally {
    setSystemTime();
    await rm(root, { recursive: true, force: true });
  }
});

it('finds a monorepo app icon without exposing ignored assets or dependencies', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-monorepo-icon-'));
  const { read: projectIcon } = createProjectIcons();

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
  const { read: projectIcon } = createProjectIcons();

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
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('keeps root precedence and deterministically ranks apps and packages ahead of fallback layouts', async () => {
  const root = await gitRoot('pi-project-icon-ranking-');

  try {
    await writeIcons(root, {
      'client/public/favicon.ico': Buffer.concat([PNG, Buffer.from('fallback')]),
      'packages/ui/public/favicon.png': PNG,
      'apps/z-site/public/favicon.png': Buffer.concat([PNG, Buffer.from('z-site')]),
      'apps/a-site/public/favicon.png': Buffer.concat([PNG, Buffer.from('a-site')]),
      'apps/site/src/app/icon.png': Buffer.concat([PNG, Buffer.from('framework')]),
      'public/favicon.png': Buffer.concat([PNG, Buffer.from('root-public')]),
      'favicon.ico': Buffer.from([0, 0, 1, 0]),
    });

    expect((await uncachedIcon(root))?.type).toBe('image/x-icon');
    await rm(join(root, 'favicon.ico'));
    expect((await uncachedIcon(root))?.bytes.toString()).toEndWith('root-public');
    await rm(join(root, 'public/favicon.png'));
    expect((await uncachedIcon(root))?.bytes.toString()).toEndWith('a-site');
    await rm(join(root, 'apps/a-site/public/favicon.png'));
    await rm(join(root, 'apps/z-site/public/favicon.png'));
    expect((await uncachedIcon(root))?.bytes.toString()).toEndWith('framework');
    await rm(join(root, 'apps/site/src/app/icon.png'));
    expect((await uncachedIcon(root))?.bytes.equals(PNG)).toBe(true);
    await rm(join(root, 'packages/ui/public/favicon.png'));
    expect((await uncachedIcon(root))?.bytes.toString()).toEndWith('fallback');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('supports nested static and asset directories and common raster formats', async () => {
  const root = await gitRoot('pi-project-icon-formats-');

  try {
    for (const [path, bytes, type] of [
      ['apps/client/web/static/icons/favicon.webp', Buffer.from('RIFF0000WEBP'), 'image/webp'],
      ['packages/site/assets/favicon.gif', Buffer.from('GIF89a'), 'image/gif'],
      ['apps/site/app/icon.jpeg', Buffer.from([255, 216, 255, 224]), 'image/jpeg'],
      ['packages/site/src/favicon.jpg', Buffer.from([255, 216, 255, 224]), 'image/jpeg'],
      ['assets/icons/favicon.png', PNG, 'image/png'],
    ] as const) {
      await writeIcons(root, { [path]: bytes });
      expect((await uncachedIcon(root))?.type).toBe(type);
      await rm(join(root, path));
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('bounds nested candidate attempts and ignores unrelated or excessively deep icons', async () => {
  const root = await gitRoot('pi-project-icon-limits-');

  try {
    await writeIcons(root, {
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

    expect(await uncachedIcon(root)).toBeUndefined();
    await rm(join(root, 'apps/site-00'), { recursive: true });
    expect((await uncachedIcon(root))?.bytes.equals(PNG)).toBe(true);
    await rm(join(root, 'apps'), { recursive: true });
    expect(await uncachedIcon(root)).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('refuses external symlinks, SVG, malformed, missing and oversized images', async () => {
  const root = await gitRoot('pi-project-icon-boundary-');
  const outside = await mkdtemp(join(tmpdir(), 'pi-project-icon-outside-'));

  try {
    await writeFile(join(outside, 'icon.png'), PNG);
    await symlink(join(outside, 'icon.png'), join(root, 'favicon.png'));
    expect(await uncachedIcon(root)).toBeUndefined();
    await rm(join(root, 'favicon.png'));
    await writeFile(join(root, 'favicon.png'), '<svg><image href="https://example.com/a"/></svg>');
    expect(await uncachedIcon(root)).toBeUndefined();
    await writeFile(join(root, 'favicon.svg'), '<svg/>');
    expect(await uncachedIcon(root)).toBeUndefined();
    await writeFile(join(root, 'favicon.png'), Buffer.concat([PNG, Buffer.alloc(256 * 1024)]));
    expect(await uncachedIcon(root)).toBeUndefined();
    await rm(join(root, 'favicon.png'));
    expect(await uncachedIcon(root)).toBeUndefined();
    await mkdir(join(root, 'favicon.png'));
    expect(await uncachedIcon(root)).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});
