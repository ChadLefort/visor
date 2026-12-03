import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { findEmptyDirectories } from './empty-directories';

const root = mkdtempSync(join(tmpdir(), 'visor-empty-bench-'));
const packages = Array.from({ length: 3000 }, (_, at) => `pkg/${at % 50}/m${at}`);
const listed = packages.map((directory) => `${directory}/index.ts`);

for (const directory of packages) mkdirSync(join(root, directory), { recursive: true });

for (const file of listed) writeFileSync(join(root, file), 'x');

mkdirSync(join(root, 'pkg/7/fresh'));
Bun.spawnSync(['git', 'init', '-q'], { cwd: root });
process.once('exit', () => rmSync(root, { recursive: true, force: true }));

export const benchmarks: Record<string, () => unknown> = {
  'code: empty folders in a 3,000-folder tree': () => findEmptyDirectories(root, listed),
};
