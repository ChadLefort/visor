import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import type { Plugin, UserConfig } from 'vite';

import { FILE_BUDGET } from './desktop/first-load-budget.ts';
import { cssOptions } from './src/build/css.ts';
import { devRequestGate } from './src/build/dev-request-gate.ts';
import { diffHighlightsHighlighter } from './src/build/diff-highlighter.ts';
import { ghosttyWebWithoutInlineWasm } from './src/build/ghostty-web.ts';
import { reactAriaEnglishOnly } from './src/build/react-aria-locales.ts';
import { reactCompilerOptions } from './src/build/react-compiler.ts';
import { externalizeServerPackages, RESOURCE_PACKAGES } from './src/build/server-externals.ts';
import { shellChunks } from './src/build/shell-chunks.ts';
import { sqlText } from './src/build/sql-text.ts';
import { textImports } from './src/build/text-imports.ts';
import type * as RuntimeModule from './src/server/runtime/runtime.server.ts';

type Runtime = typeof RuntimeModule;

type RuntimeConfig = ReturnType<Runtime['getRuntimeConfig']>;

const lifecyclePlugin = (
  runtime: Runtime | undefined,
  config: RuntimeConfig | undefined,
): Plugin => ({
  name: 'visor-lifecycle',
  configureServer(server) {
    if (config) {
      server.middlewares.use(devRequestGate(config));
    }

    runtime?.onRuntimeClose(() => server.close());

    const stop = () => {
      void runtime?.closeRuntime().catch(() => {
        console.error('Visor could not close its private storage cleanly.');
        process.exitCode = 1;
      });
    };

    server.httpServer?.once('error', stop);
    server.httpServer?.once('close', stop);
  },
});

const resolveOptions = (): UserConfig['resolve'] => ({
  tsconfigPaths: true,
});

// The d3 modules React Flow's canvas uses to drag and zoom, with what they need.
const D3_INTERACTION =
  /\/node_modules\/d3-(?:zoom|selection|drag|interpolate|transition|dispatch|timer|ease|color)\//;

const CHARTS =
  /\/node_modules\/(?:@tanstack\/charts|d3-[a-z]+|internmap|delaunator|robust-predicates)\//;

const HIGHLIGHTS_WASM_GROUP = {
  name: 'highlights-wasm',
  test: /\/node_modules\/@pierre\/highlights\/dist\/highlights\.wasm\.mjs$/,
  includeDependenciesRecursively: false,
};

// A top-level await anywhere in client code turns off Rolldown's merging of small common
// chunks for the whole build, and pages then fetch a fifth more files. Load a module lazily
// with a dynamic import where it's used instead.
const CHUNK_GROUPS = [
  // React on its own, so no React Aria group pulls it in and every page loads that group.
  { name: 'react', test: /\/node_modules\/(?:react|react-dom|scheduler)\// },
  // React Aria is over the file budget as one chunk. Its date and calendar code splits
  // off without what it depends on, so it imports from the rest and never the other way:
  // no page but those with a date field loads it, and no chunk cycle can run code before
  // it's ready. Every component formats dates, so the formatter stays with the rest.
  // The date arithmetic goes apart from the fields, as Home's todos and other everyday
  // code use it without a date field on the page.
  {
    name: 'dates',
    test: /\/node_modules\/@internationalized\/date\/dist\/private\/(?!DateFormatter)/,
    includeDependenciesRecursively: false,
  },
  {
    name: 'react-aria-dates',
    test: /\/node_modules\/(?:react-(?:aria|stately)\/dist\/private\/(?:intl\/)?(?:calendar|datepicker)|react-aria-components\/dist\/(?:private|exports)\/(?:Calendar|DateField|DatePicker|HiddenDateInput)\.)/,
    includeDependenciesRecursively: false,
  },
  // The color picker code, which only Settings uses, splits off the same way.
  {
    name: 'react-aria-colors',
    test: /\/node_modules\/(?:react-(?:aria|stately)\/dist\/private\/(?:intl\/)?color|react-aria-components\/dist\/(?:private|exports)\/Color)/,
    includeDependenciesRecursively: false,
  },
  // Every locale's strings are only data, and together they push the rest past the budget.
  {
    name: 'react-aria-intl',
    test: /\/node_modules\/react-aria(?:-components)?\/dist\/private\/(?:intl\/|[^/]+\/intlStrings\.)/,
    includeDependenciesRecursively: false,
  },
  {
    name: 'react-aria-components',
    test: /\/node_modules\/react-aria-components\//,
    includeDependenciesRecursively: false,
  },
  {
    name: 'react-aria',
    test: /\/node_modules\/(?:@react-aria|@react-stately|@react-types|react-aria|react-stately)\//,
  },
  // Forms only, so a page without one never loads the form library with the router.
  {
    name: 'tanstack-form',
    // Pacer's devtools client goes with the rest, as timing code on every page uses it.
    test: /\/node_modules\/@tanstack\/(?:react-form|form-core|pacer-lite)\//,
    includeDependenciesRecursively: false,
  },
  // Ahead of the TanStack group, so pages without Markdown never load the renderer or the
  // sanitizer GitHub's HTML goes through.
  {
    name: 'markdown-renderer',
    test: /\/node_modules\/(?:@tanstack\/markdown|hast-util-(?:from-html-isomorphic|sanitize|to-jsx-runtime))\//,
  },
  // Every page uses Query too, but with the router in one chunk the pair passed the budget.
  {
    name: 'tanstack-query',
    test: /\/node_modules\/@tanstack\/(?:react-query|query-core)\//,
  },
  // The router too: with Start in the same chunk the pair passed the budget.
  {
    name: 'tanstack-router',
    test: /\/node_modules\/@tanstack\/(?:react-router|router-core|history)\//,
  },
  // Ahead of the TanStack group too, so only Servers loads the charts and their d3 parts.
  // React Flow's drag and zoom first, which the charts share, so its canvas never loads them.
  { name: 'd3-interaction', test: D3_INTERACTION },
  { name: 'charts', test: CHARTS },
  { name: 'tanstack', test: /\/node_modules\/@tanstack\// },
  // Only a read SKILL.md's front matter needs YAML, but it would push the conversation's
  // chunk past the budget.
  { name: 'yaml', test: /\/node_modules\/yaml\// },
  // The composer's editor, with the HTML, CSS and JavaScript its Markdown pulls in. Where
  // Rolldown would otherwise put them depends on the paths it builds from, and a desktop
  // stage's copy landed them in the workspace chunk, past the budget. The other languages
  // stay apart, each loaded when a code block first needs it.
  {
    name: 'codemirror',
    test: /\/node_modules\/(?:@codemirror\/(?:view|state|language|commands|autocomplete|search|lint)|@lezer\/(?:common|lr|highlight))\//,
    includeDependenciesRecursively: false,
  },
  {
    name: 'codemirror-languages',
    test: /\/node_modules\/(?:@codemirror\/(?:language-data|lang-(?:markdown|html|css|javascript))|@lezer\/(?:markdown|html|css|javascript))\//,
    includeDependenciesRecursively: false,
  },
  // Conversations and code only need the file-name-to-language table, not the renderer.
  {
    name: 'diff-languages',
    test: /\/node_modules\/@pierre\/diffs\/dist\/utils\/getFiletypeFromFileName\.js$/,
  },
  HIGHLIGHTS_WASM_GROUP,
  {
    name: 'diff-core',
    test: /\/node_modules\/(?:(?:diff|hast-util-to-html|lru_map|@pierre\/(?:patches|theming))\/|@pierre\/diffs\/dist\/(?:utils|i18n|constants\.js|sprite\.js|style\.js|highlighter\/highlighterType\.js))/,
    includeDependenciesRecursively: false,
  },
  {
    name: 'diff-renderer',
    test: /\/node_modules\/@pierre\/(?:diffs\/|highlights\/dist\/(?!langs)[^/]+\.js$)/,
    includeDependenciesRecursively: false,
  },
  // Left alone, every icon is a chunk of its own, or one for each set of pages sharing it,
  // and a page fetched dozens of them at a few hundred bytes each. Icons go together by
  // the pages that use them, and a set under 8 kB joins the one whose pages are closest.
  {
    name: 'icons',
    test: /\/node_modules\/lucide-react\/dist\/esm\/icons\//,
    entriesAware: true,
    entriesAwareMergeThreshold: 8000,
  },
];

const buildOptions = (): UserConfig['build'] => ({
  chunkSizeWarningLimit: FILE_BUDGET / 1000,
  rolldownOptions: {
    // What the React Compiler reports fails the build, since a component it can't compile is left
    // without its memoization. `bun run app:compiler` runs the same compiler over the same code.
    onLog(level, log, handler) {
      if (log.plugin === 'vite:react-compiler') {
        throw new Error(`React Compiler: ${log.message}`);
      }

      // oxlint-disable-next-line visor/comments -- react-compiler-runtime starts with this directive
      // It only speaks to the compiler, which has run by now, so the bundle can lose it.
      if (log.code === 'MODULE_LEVEL_DIRECTIVE' && log.message.includes('"use no memo"')) return;

      handler(level, log);
    },
    output: {
      codeSplitting: { groups: CHUNK_GROUPS },
      // oxlint-disable-next-line visor/comments -- the Linux packages' tar format holds file names up to 100 characters
      // Rolldown adds every page that shares a chunk to its name, after a ~.
      chunkFileNames: ({ name }) => `assets/${name.split('~', 1)[0]}-[hash].js`,
    },
  },
});

// The parameter isn't named `config`: react-doctor 0.8.3 recurses forever reading this file when a
// parameter has the same name as the argument passed to it.
const serverOptions = (runtimeConfig: RuntimeConfig | undefined): UserConfig['server'] => ({
  host: runtimeConfig?.host,
  port: runtimeConfig?.port,
  strictPort: true,
  allowedHosts: runtimeConfig ? [new URL(runtimeConfig.origin).hostname] : undefined,
});

export default defineConfig(async ({ command }): Promise<UserConfig> => {
  const runtime =
    command === 'serve' ? await import('./src/server/runtime/runtime.server.ts') : undefined;

  const config = runtime
    ? await runtime.getRuntime().then(() => runtime.getRuntimeConfig())
    : undefined;

  return {
    envDir: false,
    plugins: [
      tanstackStart(),
      react({ compiler: reactCompilerOptions }),
      diffHighlightsHighlighter(),
      ghosttyWebWithoutInlineWasm(),
      reactAriaEnglishOnly(),
      sqlText(),
      textImports(),
      externalizeServerPackages(RESOURCE_PACKAGES),
      shellChunks(),
      lifecyclePlugin(runtime, config),
    ],
    resolve: resolveOptions(),
    css: cssOptions,
    build: buildOptions(),
    ssr: {
      noExternal: [
        /^lucide-react(?:\/|$)/,
        /^react-aria(?:-components)?(?:\/|$)/,
        /^react-stately(?:\/|$)/,
        /^@react-(?:aria|stately)\//,
      ],
    },
    // Pre-bundled dependencies skip transforms, and ghostty-web needs its build patches in dev too.
    optimizeDeps: {
      exclude: ['ghostty-web'],
      // Route code loads lazily, so without this a dependency found late leaves that page broken
      // with an outdated module until the dev server restarts.
      entries: [
        'src/routes/**/*.tsx',
        'src/web/**/*.tsx',
        '../../packages/{editor,shared,ui}/src/**/*.tsx',
        '!**/*.test.tsx',
        '!**/*.fixture.tsx',
        '!**/*.stories.tsx',
      ],
    },
    worker: {
      format: 'es',
      plugins: () => [diffHighlightsHighlighter()],
      rolldownOptions: {
        output: {
          codeSplitting: { groups: [HIGHLIGHTS_WASM_GROUP] },
        },
      },
    },
    server: serverOptions(config),
  };
});
