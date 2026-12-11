import { expect, it } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { reactAriaEnglishOnly } from './react-aria-locales';

const require = createRequire(import.meta.url);

const packageFile = (pkg: string, subpath: string) =>
  join(dirname(require.resolve(`${pkg}/package.json`)), subpath);

const transform = (source: string, id: string) => {
  const hook = reactAriaEnglishOnly().transform;
  const handler = typeof hook === 'function' ? hook : hook?.handler;

  if (!handler) throw new Error('Expected transform hook');

  return handler.call({} as never, source, id, undefined as never);
};

it('keeps only en-US in React Aria intlStrings tables', async () => {
  for (const id of [
    packageFile('react-aria', 'dist/private/tree/intlStrings.mjs'),
    packageFile('react-aria', 'dist/private/tooltip/intlStrings.mjs'),
    packageFile('react-aria-components', 'dist/private/intlStrings.mjs'),
    packageFile('react-stately', 'dist/private/datepicker/intlStrings.mjs'),
  ]) {
    const source = await readFile(id, 'utf8');
    const result = await transform(source, id);

    expect(typeof result === 'object' ? result?.code : result).toMatch(
      /^import enUS from "\.\.?\/intl\/(?:[^/]+\/)?en-US\.mjs";\nexport default \{ 'en-US': enUS \};\n$/,
    );
  }
});

it('ignores unrelated modules', async () => {
  expect(await transform('export default {};', '/app/src/foo.ts')).toBeUndefined();
});
