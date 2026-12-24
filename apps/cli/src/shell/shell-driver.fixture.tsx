// oxlint-disable-next-line visor/comments -- usage for site screenshots and launchers
// Usage: bun shell-driver.fixture.tsx '<json script>' — prints one JSON line with frames before and
// after each key; apps/site/screenshots/terminal.ts consumes the same output. Its launchers point
// XDG_CONFIG_HOME at an empty home, so the shell loads the default config.

import type { RGBA } from '@opentui/core';
import { testRender } from '@opentui/react/test-utils';
import { AppShell } from '@visor/cli-shared/app/AppShell';
import type { View } from '@visor/cli-shared/app/view';
import { noChats } from '@visor/cli-shared/chat/backend/backend.fixture';
import { usageFixture } from '@visor/cli-shared/features/ai-usage/client.fixture';
import { portFixture, toolsFixture } from '@visor/cli-shared/features/tools/client.fixture';
import { managedClient } from '@visor/cli-shared/managed/client';
import { queryClient } from '@visor/cli-shared/query-client';
import { setupFixture } from '@visor/cli-shared/setup/client/client.fixture';
import { z } from 'zod';

import { loadConfig } from '~/config';
import { definition } from '~/definition';

import { GITHUB, seedHome, USAGE } from './shell.fixture';

// Wrapping every update in act() is not possible across the native renderer boundary.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });

const script = z
  .object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    keys: z.array(z.object({ key: z.string(), ctrl: z.boolean().optional() })),
    view: z
      .custom<View>((value) => z.looseObject({ name: z.string() }).safeParse(value).success)
      .optional(),
  })
  .parse(JSON.parse(process.argv[2] ?? ''));

seedHome(queryClient);

const offline = managedClient({
  select: async () => ({ name: 'fixture', services: [], launches: () => [] }),
  run: async () => ({ ok: false, error: 'This fixture runs no managed commands.' }),
  docker: {
    ready: async () => false,
    run: async () => {
      throw new Error('This fixture runs no Docker.');
    },
  },
});

const setup = await testRender(
  <AppShell
    github={GITHUB}
    tools={toolsFixture({ ports: [portFixture(5173)] }).tools}
    usage={usageFixture(() => USAGE)}
    definition={definition}
    config={loadConfig()}
    chats={noChats}
    ring={() => {}}
    setup={setupFixture()}
    initialView={script.view}
    managed={offline}
    appearance={{
      read: async () => undefined,
      choose: async () => {
        throw new Error('This fixture saves no theme.');
      },
    }}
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

// oxlint-disable-next-line visor/comments -- the CLI's animation step gap
// Longer than the gap between two steps of an animation, like the usage bars filling over 600 ms,
// so a frame held this long has finished moving.
const SETTLED_FOR_MS = 250;
const POLL_MS = 25;
const SETTLE_LIMIT_MS = 10_000;

type Runs = { text: string; fg: string; bg: string; bold: boolean; width: number }[][];

const frames: string[] = [];
const runs: Runs[] = [];

const draw = async () => {
  await setup.renderOnce();

  const spans: Runs = setup.captureSpans().lines.map((line) =>
    line.spans.map((span) => ({
      text: span.text,
      fg: hex(span.fg),
      bg: hex(span.bg),
      bold: Boolean(span.attributes & BOLD),
      width: span.width,
    })),
  );

  return { frame: setup.captureCharFrame(), spans, drawn: JSON.stringify(spans) };
};

const capture = async () => {
  const deadline = Date.now() + SETTLE_LIMIT_MS;
  let last = await draw();
  let since = Date.now();

  while (Date.now() - since < SETTLED_FOR_MS) {
    if (Date.now() > deadline) throw new Error(`The shell never settled:\n${last.frame}`);

    await Bun.sleep(POLL_MS);

    const next = await draw();

    if (next.drawn !== last.drawn || queryClient.isFetching() || queryClient.isMutating()) {
      since = Date.now();
    }

    last = next;
  }

  frames.push(last.frame);
  runs.push(last.spans);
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
