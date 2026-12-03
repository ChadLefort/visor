import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test, visit } from './demo.fixture';

const FILE = 'src/greeting.ts';

test('the Code view hears a change written to the repository', async ({ page, demo }) => {
  const path = join(demo.repository, FILE);
  const original = await readFile(path, 'utf8');

  // oxlint-disable-next-line visor/comments
  // The directory's change stream sends its headers only once FFF's watcher has registered it.
  const watching = page.waitForResponse((response) => {
    const url = new URL(response.url());

    return (
      url.pathname.endsWith('/changes') &&
      url.searchParams.get('folder') === demo.repository &&
      response.ok()
    );
  });

  await visit(page, `/code?${new URLSearchParams({ folder: demo.repository, file: FILE })}`);

  const editor = page.getByRole('textbox', { name: `Contents of ${FILE}` });

  await expect(editor).toContainText('export const greeting');
  await watching;

  try {
    await writeFile(path, `${original}\nexport const wave = 'Written by the end-to-end test';\n`);
    await expect(editor).toContainText('Written by the end-to-end test');
  } finally {
    await writeFile(path, original);
  }

  await expect(editor).not.toContainText('Written by the end-to-end test');
});
