import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';

import { createConfinement } from '~/server/files/confinement';

import { artifactSource } from './artifact-files';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

const encoded = (text: string) => Buffer.from(text).toString('base64');

const fixture = async () => {
  const home = await mkdtemp(join(tmpdir(), 'pi-artifact-files-'));
  const profile = join(home, '.config', 'visor');
  const pages = join(home, 'work', 'report');

  directories.push(home);
  await mkdir(profile, { recursive: true });
  await mkdir(join(pages, 'shots'), { recursive: true });
  await writeFile(join(profile, 'state.sqlite'), 'secret database');
  await writeFile(join(pages, 'shots', 'home.png'), 'home png');
  await writeFile(join(pages, 'logo.svg'), '<svg/>');
  await writeFile(join(home, 'work', 'wide.jpg'), 'wide jpg');

  const vm = join(home, 'work');

  const options = (item: { sandboxed?: true; readOnly?: string[] } = {}) => ({
    api: {
      env: new NodeExecutionEnv({ cwd: join(home, 'work') }),
      snapshot: async () => ({ item }),
    } as unknown as ToolExecutionApi,
    context: BACKGROUND_CONTEXT,
    confinement: createConfinement(join(home, 'memory')),
  });

  return { home, profile, pages, vm, options };
};

test('publishes a file and embeds the pictures its page names on disk', async () => {
  const { home, pages, options } = await fixture();
  const absolute = join(home, 'work', 'wide.jpg');

  await writeFile(
    join(pages, 'index.html'),
    [
      '<img src="shots/home.png">',
      `<img src='${absolute}'>`,
      `<img src="${pathToFileURL(join(pages, 'logo.svg')).href}">`,
      '<script>image.src = "shots/home.png"</script>',
      '<img data-src="./logo.svg">',
      '<img src="https://cdn.example.com/a.png"><img src="//cdn.example.com/b.png">',
      '<img src="data:image/png;base64,AAAA"><script src="app.js"></script>',
      '<img src="shots/gone.png">',
    ].join('\n'),
  );

  const { content, missing } = await artifactSource(
    { kind: 'html', path: join(pages, 'index.html') },
    options(),
  );

  expect(content.split('\n')).toEqual([
    `<img src="data:image/png;base64,${encoded('home png')}">`,
    `<img src='data:image/jpeg;base64,${encoded('wide jpg')}'>`,
    `<img src="data:image/svg+xml;base64,${encoded('<svg/>')}">`,
    `<script>image.src = "data:image/png;base64,${encoded('home png')}"</script>`,
    `<img data-src="data:image/svg+xml;base64,${encoded('<svg/>')}">`,
    '<img src="https://cdn.example.com/a.png"><img src="//cdn.example.com/b.png">',
    '<img src="data:image/png;base64,AAAA"><script src="app.js"></script>',
    '<img src="shots/gone.png">',
  ]);
  expect(missing).toEqual(['shots/gone.png']);
});

test('content finds its pictures from the working directory, and other kinds stay as written', async () => {
  const { options } = await fixture();

  expect(
    (await artifactSource({ kind: 'html', content: '<img src="wide.jpg">' }, options())).content,
  ).toBe(`<img src="data:image/jpeg;base64,${encoded('wide jpg')}">`);

  expect(
    await artifactSource({ kind: 'markdown', content: '<img src="wide.jpg">' }, options()),
  ).toEqual({ content: '<img src="wide.jpg">', missing: [] });
});

test('takes content or a path, never both or an empty file', async () => {
  const { pages, options } = await fixture();

  await writeFile(join(pages, 'empty.md'), '');

  await expect(
    artifactSource({ kind: 'html', content: '<p>', path: 'index.html' }, options()),
  ).rejects.toThrow('not both');
  await expect(artifactSource({ kind: 'html' }, options())).rejects.toThrow('content or as');
  await expect(
    artifactSource({ kind: 'markdown', path: join(pages, 'empty.md') }, options()),
  ).rejects.toThrow('is empty');
  await expect(artifactSource({ kind: 'html', path: 'missing.html' }, options())).rejects.toThrow(
    "Couldn't read",
  );
});

test("a sandboxed chat can't publish a file out of its reach, as the page or a picture in it", async () => {
  const { profile, pages, vm, options } = await fixture();

  await symlink(join(profile, 'state.sqlite'), join(pages, 'innocent.png'));
  await writeFile(join(pages, 'page.html'), '<img src="innocent.png">');

  const page = { kind: 'html' as const, path: join(pages, 'page.html') };
  const secret = { kind: 'markdown' as const, path: join(profile, 'state.sqlite') };

  const review = { sandboxed: true as const, readOnly: [vm] };

  await expect(artifactSource(page, options(review))).rejects.toThrow('project checkouts');
  await expect(artifactSource(secret, options(review))).rejects.toThrow('project checkouts');

  expect((await artifactSource(page, options())).content).toContain(encoded('secret database'));
});

test.each<{ sandboxed?: true; readOnly?: string[] }>([
  {},
  { sandboxed: true, readOnly: [tmpdir()] },
])('an unreadable image is missing while the HTML and readable images load (%j)', async (item) => {
  const { pages, options } = await fixture();
  const picture = join(pages, 'shots/home.png');

  await chmod(picture, 0o000);

  try {
    const page = '<h1>Report</h1><img src="shots/home.png"><img src="logo.svg">';

    const result = await artifactSource(
      { kind: 'html', content: page },
      {
        ...options(item),
        api: { ...options(item).api, env: new NodeExecutionEnv({ cwd: pages }) },
      },
    );

    expect(result.missing).toEqual(['shots/home.png']);
    expect(result.content).toBe(
      `<h1>Report</h1><img src="shots/home.png"><img src="data:image/svg+xml;base64,${encoded('<svg/>')}">`,
    );
  } finally {
    await chmod(picture, 0o600);
  }
});
