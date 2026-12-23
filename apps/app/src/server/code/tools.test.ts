import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi, ToolRegistration } from '@earendil-works/pi-durable';
import { compile } from '@earendil-works/pi-schema';

import { createConfinement } from '~/server/files/confinement';

import { fakeCodeIndexes } from './search/code-index.fixture';
import { createCodeFinders } from './search/finders';
import { createCodeTools } from './tools';

const finders = createCodeFinders({ open: fakeCodeIndexes().open });

const cleanups: string[] = [];

afterEach(async () => {
  finders.close();

  for (const root of cleanups.splice(0)) await rm(root, { recursive: true, force: true });
});

const invoke = async (
  cwd: string,
  name: string,
  args: Record<string, unknown>,
  conversation: { sandboxed?: true; vm?: string } = {},
) => {
  const tools: ToolRegistration[] = createCodeTools(finders, createConfinement('/memory'));
  const tool = tools.find((item) => item.name === name);

  const api = {
    env: { cwd },
    conversationId: 'chat',
    snapshot: async () => ({ item: conversation }),
  } as unknown as ToolExecutionApi;

  const result = await tool?.execute(args, api, BACKGROUND_CONTEXT);
  const [item] = result?.output ?? [];

  return item?.type === 'text' ? item.text : '';
};

it('finds files and grep matches in the conversation directory, falling back to fuzzy', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-code-tools-'));

  cleanups.push(root);

  await mkdir(join(root, 'src'));
  await writeFile(
    join(root, 'src/checkout.ts'),
    'const total = 1;\nexport const chargeCustomer = total;\n',
  );
  Bun.spawnSync(['git', 'init', '-q'], { cwd: root });

  expect(await invoke(root, 'find_files', { query: 'chekout' })).toContain('src/checkout.ts');
  expect(await invoke(root, 'grep', { query: 'chargeCustomer', context: 1 })).toBe(
    'src/checkout.ts\n  1- const total = 1;\n  2: export const chargeCustomer = total;',
  );
  expect(await invoke(root, 'grep', { query: 'chargeCustomr' })).toStartWith(
    'No exact matches. Closest fuzzy matches:\n\nsrc/checkout.ts',
  );
});

it('shows at most 5 lines of context and says so when asked for more', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-code-context-'));

  cleanups.push(root);

  const lines = Array.from({ length: 20 }, (_, index) => `const line${index + 1} = ${index};`);

  lines[9] = 'export const target = 1;';
  await writeFile(join(root, 'long.ts'), `${lines.join('\n')}\n`);
  Bun.spawnSync(['git', 'init', '-q'], { cwd: root });

  const [, grep] = createCodeTools(finders, createConfinement('/memory'));

  // Pi checks the arguments before the tool runs, so more context must pass that check.
  expect(compile(grep.parameters).check({ query: 'target', context: 12 })).toBe(true);

  const widest = await invoke(root, 'grep', { query: 'target', context: 5 });
  const asked = await invoke(root, 'grep', { query: 'target', context: 12 });

  expect(widest).toStartWith('long.ts\n  5- const line5 = 4;');
  expect(widest).toEndWith('  15- const line15 = 14;');
  expect(asked).toBe(`${widest}\n\nContext goes up to 5 lines, so 5 are shown, not 12.`);
});

it('says when grep stops before searching every file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-code-more-'));

  cleanups.push(root);

  for (const name of ['a', 'b', 'c']) {
    await writeFile(join(root, `${name}.ts`), 'const shared = 1;\n');
  }

  Bun.spawnSync(['git', 'init', '-q'], { cwd: root });

  expect(await invoke(root, 'grep', { query: 'shared', limit: 1 })).toContain(
    'Stopped before searching every file',
  );
  expect(await invoke(root, 'grep', { query: 'shared' })).not.toContain('Stopped');
});

it('in a memory review, searches a project checkout and refuses a folder outside it', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-code-hidden-')));
  const checkout = join(root, 'checkout');
  const review = { sandboxed: true as const, readOnly: [checkout] };
  const refused = 'A memory review reads only its memory and its project checkouts.';

  cleanups.push(root);

  await mkdir(checkout);
  await writeFile(join(root, 'secrets.ts'), 'export const token = "hidden-token";\n');
  await writeFile(join(checkout, 'notes.ts'), 'export const token = "open-token";\n');
  Bun.spawnSync(['git', 'init', '-q'], { cwd: root });

  expect(await invoke(checkout, 'grep', { query: 'token' }, review)).toContain('open-token');
  await expect(invoke(root, 'grep', { query: 'token' }, review)).rejects.toThrow(refused);
  await expect(invoke(root, 'find_files', { query: 'secrets' }, review)).rejects.toThrow(refused);
  expect(await invoke(root, 'find_files', { query: 'secrets' })).toContain('secrets.ts');
});
