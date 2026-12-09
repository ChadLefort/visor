import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { GITHUB } from '@visor/shared/site';

import { llmsFull, llmsIndex } from './llms';

const docs = (links: string) => llmsIndex(`## Docs\n\n${links}\n`);

test('relative README links point at GitHub, and absolute or in-page ones stay', () => {
  expect(docs('[latest release](../../releases/latest)')).toContain(
    `[latest release](${GITHUB}/releases/latest)`,
  );
  expect(docs('[contract](docs/north-star.md)')).toContain(
    `[contract](${GITHUB}/blob/main/docs/north-star.md)`,
  );
  expect(docs('[Bun](https://bun.sh) and [steps](#install)')).toContain(
    '[Bun](https://bun.sh) and [steps](#install)',
  );
});

const readme = () => Bun.file(join(import.meta.dir, '../../../../README.md')).text();

test('llms.txt is a reading list: a summary, then links, the docs among them', async () => {
  const text = llmsIndex(await readme());

  expect(text.startsWith('# Visor\n\n> ')).toBe(true);
  expect(text).toContain('/llms-full.txt');
  expect(text).toContain(`${GITHUB}/blob/main/docs/internal/README.md`);
  expect(text).toContain('/docs/install/macos/');
  expect(text).not.toContain('](docs/');
});

test('llms-full.txt carries the README’s install, run and how-it-works sections', async () => {
  const text = llmsFull(await readme());

  expect(text.startsWith('# Visor\n\n> ')).toBe(true);

  for (const heading of ['## Install', '## Run from a checkout', '## How it works', '## Docs']) {
    expect(text).toContain(heading);
  }

  expect(text).not.toContain('](docs/');
  expect(text).not.toContain('](../../');
});

test('a missing README section fails rather than publishing the files without it', () => {
  expect(() => llmsFull('## Install Visor\n\nSteps.\n')).toThrow('"## Install" section');
  expect(() => llmsIndex('# Visor\n')).toThrow('"## Docs" section');
});

test('a README with Windows line endings reads the same', () => {
  const readme = '## Docs\n\nRead them.\n## Install\n\nDownload it.\n';

  expect(llmsIndex(readme.replaceAll('\n', '\r\n'))).toBe(llmsIndex(readme));
});
