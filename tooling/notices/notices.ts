// `bun run notices` writes the third-party notices: THIRD-PARTY-NOTICES.md at the root and one file
// in each download. `bun run notices:check`, part of `bun run check`, fails when one is stale.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { fetchedOnUse } from './components';
import { downloads } from './downloads';
import { renderDownload, renderRoot } from './render';

const root = join(import.meta.dir, '../..');

export const noticeFiles = async (): Promise<Record<string, string>> => {
  const all = await downloads(root);

  return {
    'THIRD-PARTY-NOTICES.md': renderRoot(all, fetchedOnUse()),
    ...Object.fromEntries(all.map((download) => [download.file, renderDownload(download)])),
  };
};

const current = (path: string) => {
  try {
    return readFileSync(join(root, path), 'utf8');
  } catch {
    return undefined;
  }
};

export const staleNotices = async () =>
  Object.entries(await noticeFiles())
    .filter(([path, text]) => current(path) !== text)
    .map(([path]) => path);

if (import.meta.main) {
  if (process.argv.includes('--check')) {
    const stale = await staleNotices();

    if (stale.length) {
      console.error(`${stale.join('\n')}\nRun bun run notices and commit what it writes.`);
      process.exit(1);
    }

    console.log('The third-party notices are current.');
  } else {
    for (const [path, text] of Object.entries(await noticeFiles())) {
      await Bun.write(join(root, path), text);
    }
  }
}
