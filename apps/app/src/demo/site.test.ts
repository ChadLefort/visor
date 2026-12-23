import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { startDemoSite } from './site';

const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  for (const clean of cleanups.splice(0).reverse()) await clean();
});

it("follows the repository's rule for the chamber in test", async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-demo-site-'));
  const stylesheet = join(root, 'site.css');

  cleanups.push(() => rm(root, { recursive: true, force: true }));
  await writeFile(stylesheet, '.chamber-testing {\n  color: blue;\n}\n');

  const site = startDemoSite(stylesheet);

  cleanups.push(() => site.stop(true));

  const response = await fetch(new URL('/chambers/style', site.url));
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();

  const until = async (text: string) => {
    let seen = '';

    while (!seen.includes(text)) {
      const next = await reader?.read();

      if (!next || next.done) break;

      seen += next.value;
    }

    return seen;
  };

  expect(await until('blue')).toContain('.chamber-testing');
  await writeFile(stylesheet, '.chamber-testing {\n  color: red;\n}\n');
  expect(await until('red')).toContain('red');
  await reader?.cancel();
});
