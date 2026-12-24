import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test, visit } from './demo.fixture';

const FILE = 'src/greeting.ts';

test('the Code view hears a change written to the repository', async ({ page, demo }) => {
  const path = join(demo.repository, FILE);
  const original = await readFile(path, 'utf8');

  await visit(page, `/code?${new URLSearchParams({ folder: demo.repository, file: FILE })}`);

  const editor = page.getByRole('textbox', { name: `Contents of ${FILE}` });

  await expect(editor).toContainText('export const greeting');

  let writes = 0;

  try {
    await expect(async () => {
      writes += 1;
      await writeFile(path, `${original}\nexport const wave = 'Written ${writes} times';\n`);
      await expect(editor).toContainText(`Written ${writes} times`, { timeout: 2000 });
    }).toPass();
  } finally {
    await writeFile(path, original);
  }

  await expect(editor).not.toContainText('Written');
});
