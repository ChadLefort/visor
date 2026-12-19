import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { REACT_DEVELOPMENT } from './production-build';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

const built = async (development: boolean) => {
  const directory = await mkdtemp(join(import.meta.dir, '.production-build-'));

  directories.push(directory);
  await Bun.write(
    join(directory, 'page.ts'),
    "import { renderToString } from 'react-dom/server';\nconsole.log(renderToString(null));\n",
  );

  const { outputs } = await Bun.build({
    entrypoints: [join(directory, 'page.ts')],
    target: 'bun',
    development,
  });

  return (await Promise.all(outputs.map((output) => output.text()))).join('');
};

test("the shipped builds leave React's development build out", async () => {
  expect(await built(false)).not.toContain(REACT_DEVELOPMENT);
  expect(await built(true)).toContain(REACT_DEVELOPMENT);
});
