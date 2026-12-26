import { expect, test } from 'bun:test';

import { ships } from './shipped';

test('ships what Visor runs in a VM', () => {
  const kept = [
    'bun',
    'package.json',
    'apps/app/serve.ts',
    'apps/app/dist/server/server.js',
    'apps/cli/bin/visor.ts',
    'apps/site/package.json',
    'node_modules/zod/index.js',
    'node_modules/zod/README.md',
    'node_modules/@visor/shared',
    'node_modules/@typescript/typescript-linux-arm64/lib/lib.dom.d.ts',
    'node_modules/@opentui/core/chunk-bun-rsdysmkp.js.map',
  ];

  expect(kept.filter((path) => !ships(path))).toEqual([]);
});

test('leaves out what only builds or tests Visor, and what a VM can not run', () => {
  const left = [
    'apps/site/src/content.config.ts',
    'apps/app/desktop/windows/main.ts',
    'apps/app/src/web/chats/NewChat.test.tsx',
    'node_modules/zod/index.js.map',
    'node_modules/zod/index.d.ts',
    'node_modules/@rolldown/binding-linux-arm64-gnu/rolldown.node',
    'node_modules/@github/copilot-language-server-linux-arm64/copilot-language-server',
    'node_modules/drizzle-kit/node_modules/esbuild/bin/esbuild',
    'node_modules/expo-device-hub/dist/index.js',
  ];

  expect(left.filter(ships)).toEqual([]);
});
