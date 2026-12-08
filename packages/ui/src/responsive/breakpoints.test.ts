import { expect, test } from 'bun:test';

import { PHONE_QUERY } from './breakpoints';

const stylesheet = (name: string) => Bun.file(`${import.meta.dir}/../assets/styles/${name}`).text();

const writtenOut = (css: string) =>
  Array.from(css.matchAll(/\/\*[^*]*PHONE_QUERY[^*]*\*\/\s*@media ([^{]+)\{/g), ([, query = '']) =>
    query.trim(),
  );

test('the breakpoint names in media.css are the phone breakpoint scripts read', async () => {
  const css = await stylesheet('media.css');
  const width = Number(/\(max-width: (\d+)px\)/.exec(PHONE_QUERY)?.[1]);

  expect(css).toContain(`@custom-media --phone ${PHONE_QUERY};`);
  expect(css).toContain(`@custom-media --wider-than-phone (min-width: ${width + 1}px);`);
});

test('every copy of the phone breakpoint written out in a shared stylesheet matches it', async () => {
  for (const name of ['tokens.css', 'components.css']) {
    const queries = writtenOut(await stylesheet(name));

    expect(queries).not.toBeEmpty();

    for (const query of queries) expect(query).toContain(PHONE_QUERY);
  }
});
