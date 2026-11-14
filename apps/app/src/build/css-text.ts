import { readFile } from 'node:fs/promises';

import type { Plugin } from 'vite';

// Only this module reads stylesheets as text, to resolve themes on the server.
const IMPORTER = /\/packages\/ui\/src\/themes\/theme-tokens\.ts$/;
// A virtual id that no longer ends in `.css`, so Vite's CSS pipeline never takes the import.
const PREFIX = '\0visor-css-text:';
const SUFFIX = '.text';

// Bun imports a stylesheet as text with `with { type: 'text' }`; Vite ignores that attribute and
// would load it as styles, so the theme resolver's stylesheets come in as strings here too.
export const cssText = (): Plugin => ({
  name: 'visor-css-text',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (!importer || !IMPORTER.test(importer) || !source.endsWith('.css')) return;

    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });

    return resolved && `${PREFIX}${resolved.id.replace(/\?.*$/, '')}${SUFFIX}`;
  },
  load: {
    filter: { id: /^\0visor-css-text:/ },
    async handler(id) {
      if (!id.startsWith(PREFIX)) return;

      const path = id.slice(PREFIX.length, -SUFFIX.length);

      // Rebuilds and the dev server pick up an edit to the stylesheet.
      this.addWatchFile(path);

      const text = await readFile(path, 'utf8');

      return { code: `export default ${JSON.stringify(text)};`, map: null, moduleType: 'js' };
    },
  },
});
