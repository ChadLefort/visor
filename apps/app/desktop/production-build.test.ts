import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { PRODUCTION_DEFINE, REACT_DEVELOPMENT } from '@visor/shared/build/production-build';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

const built = async (define: Record<string, string>) => {
  const directory = await mkdtemp(join(import.meta.dir, '.production-build-'));

  directories.push(directory);
  await Bun.write(
    join(directory, 'page.ts'),
    "import { renderToString } from 'react-dom/server';\nconsole.log(renderToString(null));\n",
  );

  const { outputs } = await Bun.build({
    entrypoints: [join(directory, 'page.ts')],
    target: 'bun',
    define,
  });

  return (await Promise.all(outputs.map((output) => output.text()))).join('');
};

test("the shipped builds' setting leaves React's development build out", async () => {
  expect(await built({})).toContain(REACT_DEVELOPMENT);
  expect(await built(PRODUCTION_DEFINE)).not.toContain(REACT_DEVELOPMENT);
});
