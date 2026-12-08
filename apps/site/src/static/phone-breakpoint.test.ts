import { expect, test } from 'bun:test';

import { PHONE_QUERY } from '@visor/ui/responsive/breakpoints';

const writtenOut = (css: string) =>
  Array.from(css.matchAll(/\/\*[^*]*PHONE_QUERY[^*]*\*\/\s*@media ([^{]+)\{/g), ([, query = '']) =>
    query.trim(),
  );

test("the site's copies of the phone breakpoint match the app's", async () => {
  for (const path of ['../site.css', '../theme/theme-picker.css']) {
    const queries = writtenOut(await Bun.file(`${import.meta.dir}/${path}`).text());

    expect(queries).not.toBeEmpty();

    for (const query of queries) expect(query).toContain(PHONE_QUERY);
  }
});
