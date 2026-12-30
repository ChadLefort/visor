import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

import type { Plugin } from 'vite';

// The modules that read a file as text with `with { type: 'text' }`, which Bun does on its own, and
// what each reads so. Vite ignores that attribute and would load a stylesheet as styles or a script
// as code, so these come in as strings here too.
const TEXT_IMPORTS: { importer: RegExp; source: RegExp; packageName?: string }[] = [
  { importer: /\/packages\/ui\/src\/themes\/theme-tokens\.ts$/, source: /\.css$/ },
  {
    importer: /\/apps\/app\/src\/server\/workflow\/artifacts\.ts$/,
    source: /^mermaid\/dist\/mermaid\.min\.js$/,
    packageName: 'mermaid',
  },
  { importer: /\/apps\/app\/src\/server\/mcp\/skills\/skills\.ts$/, source: /\/SKILL\.md$/ },
  { importer: /\/server\/database\/migrations\/embedded\.ts$/, source: /\.sql$/ },
];

// A virtual id that doesn't end in the file's extension, so none of Vite's pipelines take it.
const PREFIX = '\0visor-text:';
const SUFFIX = '.text';

export const textImports = (): Plugin => ({
  name: 'visor-text-imports',
  enforce: 'pre',
  // The dev server hands a package it would externalize straight to Bun without asking any plugin
  // to resolve it, so Bun would run Mermaid's build as code. Vite matches these by package name.
  configEnvironment: () => ({
    resolve: { noExternal: TEXT_IMPORTS.flatMap(({ packageName }) => packageName ?? []) },
  }),
  async resolveId(source, importer, options) {
    if (
      !importer ||
      !TEXT_IMPORTS.some((item) => item.importer.test(importer) && item.source.test(source))
    ) {
      return;
    }

    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });

    // The server build keeps packages external, naming one as it was written rather than its file.
    const path =
      resolved && !resolved.external
        ? resolved.id.replace(/\?.*$/, '')
        : createRequire(importer).resolve(source);

    return `${PREFIX}${path}${SUFFIX}`;
  },
  load: {
    filter: { id: /^\0visor-text:/ },
    async handler(id) {
      if (!id.startsWith(PREFIX)) return;

      const path = id.slice(PREFIX.length, -SUFFIX.length);

      this.addWatchFile(path);

      const text = await readFile(path, 'utf8');

      return { code: `export default ${JSON.stringify(text)};`, map: null, moduleType: 'js' };
    },
  },
});
