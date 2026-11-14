// fallow-ignore-file unused-file -- Launched with Bun by definition.shell.test.ts to load OpenTUI's native renderer.
// Usage: bun driver.tsx '<json script>' — prints one JSON line with a frame before and after each key,
// each as text and as rows of runs with their colors, weight and width in cells. The site's
// terminal screenshot draws from the same line (apps/site/screenshots/terminal.ts).

import type { RGBA } from '@opentui/core';
import { testRender } from '@opentui/react/test-utils';
import { AppShell } from '@visor/cli-shared/app/AppShell';
import { managedClient } from '@visor/cli-shared/managed/client';
import { queryClient } from '@visor/cli-shared/query-client';
import type { View } from '@visor/cli-shared/types/view';
import { z } from 'zod';

import { defaultConfig } from '~/config';
import { definition } from '~/definition';

import { seedHome } from './shell.fixture';

// Wrapping every update in act() is not possible across the native renderer boundary.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });

const script = z
  .object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    keys: z.array(z.object({ key: z.string(), ctrl: z.boolean().optional() })),
    /** The view a command opens, such as `visor usage`; plain `visor` without one. */
    view: z
      .custom<View>((value) => typeof value === 'object' && value !== null && 'name' in value)
      .optional(),
    /** Long enough for the usage bars to finish filling. */
    settleMs: z.number().int().nonnegative().default(800),
  })
  .parse(JSON.parse(process.argv[2] ?? ''));

seedHome(queryClient);

// The script seeds what Home shows, so a managed command here would be a mistake.
const offline = managedClient({
  select: async () => ({ name: 'fixture', services: [], launches: () => [] }),
  run: async () => ({ ok: false, error: 'This fixture runs no managed commands.' }),
  docker: { ready: async () => false, workspaces: async () => [] },
});

const setup = await testRender(
  <AppShell
    definition={definition}
    config={defaultConfig}
    initialView={script.view}
    managed={offline}
    onExit={async () => {}}
  />,
  { width: script.width, height: script.height },
);

const hex = (color: RGBA) =>
  `#${color
    .toInts()
    .slice(0, 3)
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;

const BOLD = 1;

const frames: string[] = [];
const runs: { text: string; fg: string; bg: string; bold: boolean; width: number }[][][] = [];

const capture = async () => {
  await Bun.sleep(script.settleMs);
  await setup.renderOnce();
  frames.push(setup.captureCharFrame());
  runs.push(
    setup.captureSpans().lines.map((line) =>
      line.spans.map((span) => ({
        text: span.text,
        fg: hex(span.fg),
        bg: hex(span.bg),
        bold: Boolean(span.attributes & BOLD),
        width: span.width,
      })),
    ),
  );
};

await capture();

for (const { key, ctrl } of script.keys) {
  setup.mockInput.pressKey(key, ctrl ? { ctrl } : undefined);
  await capture();
}

queryClient.clear();
setup.renderer.destroy();
process.stdout.write(`${JSON.stringify({ frames, runs })}\n`);
process.exit(0);
