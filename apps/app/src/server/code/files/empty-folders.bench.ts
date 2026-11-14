import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { findEmptyFolders } from './empty-folders';

// A repository of 3,000 packages in 50 groups, each holding a file, and one empty folder. The walk
// reads every folder once, so its time grows with the tree; past its 1.5 second budget it'd give up.
const root = mkdtempSync(join(tmpdir(), 'visor-empty-bench-'));
const packages = Array.from({ length: 3000 }, (_, at) => `pkg/${at % 50}/m${at}`);
const listed = packages.map((folder) => `${folder}/index.ts`);

for (const folder of packages) mkdirSync(join(root, folder), { recursive: true });

for (const file of listed) writeFileSync(join(root, file), 'x');

mkdirSync(join(root, 'pkg/7/fresh'));
Bun.spawnSync(['git', 'init', '-q'], { cwd: root });
process.once('exit', () => rmSync(root, { recursive: true, force: true }));

export const benchmarks: Record<string, () => unknown> = {
  'code: empty folders in a 3,000-folder tree': () => findEmptyFolders(root, listed),
};
