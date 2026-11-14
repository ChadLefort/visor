import { readFile } from 'node:fs/promises';

import type { Plugin } from 'vite';

const SQL = /\.sql(?:\?.*)?$/;

// The database migrations import their SQL as text (`with { type: 'text' }`), which Bun does on
// its own. Vite ignores that attribute, so this gives it the same string.
export const sqlText = (): Plugin => ({
  name: 'visor-sql-text',
  enforce: 'pre',
  load: {
    filter: { id: SQL },
    async handler(id) {
      if (!SQL.test(id)) return;

      const text = await readFile(id.replace(/\?.*$/, ''), 'utf8');

      return { code: `export default ${JSON.stringify(text)};`, map: null, moduleType: 'js' };
    },
  },
});
