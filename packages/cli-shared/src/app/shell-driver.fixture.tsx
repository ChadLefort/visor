import { mock } from 'bun:test';

import type { RGBA } from '@opentui/core';
import { MouseButtons } from '@opentui/core/testing';
import type { MouseButton } from '@opentui/core/testing';
import { testRender } from '@opentui/react/test-utils';
import type { CliConfig } from '@visor/cli-shared/cli/config';
import { usageFixture } from '@visor/cli-shared/features/ai-usage/client.fixture';
import { AI_USAGE_DEFAULTS } from '@visor/cli-shared/features/ai-usage/config';
import { noGithub } from '@visor/cli-shared/features/github/client.fixture';
import { noTools } from '@visor/cli-shared/features/tools/client.fixture';
import { managedClient } from '@visor/cli-shared/managed/client';
import { queryClient } from '@visor/cli-shared/query-client';
import { act } from 'react';

import { noChats } from '../chat/backend/backend.fixture';
import { setupFixture } from '../setup/client/client.fixture';
import { AppShell } from './AppShell';
import type { AppShellProps } from './AppShell';

// oxlint-disable-next-line visor/comments -- pbcopy would write the owner's clipboard
// The test window has no terminal to hand a copy to, and the clipboard is the owner's.
void mock.module('@visor/cli-shared/hooks/useSelectionClipboard', () => ({
  copyText: () => {},
  useSelectionClipboard: () => {},
}));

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

const NO_REPOSITORY = { repo: '/no/repository', root: '/no/repository.worktrees' };

const HEIGHT = 40;
const DRAWS = 1000;

const hexOf = (color: RGBA) =>
  `#${color
    .toInts()
    .slice(0, 3)
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;

type ShellOptions = Pick<AppShellProps, 'definition'> &
  Partial<
    Pick<
      AppShellProps,
      | 'initialView'
      | 'chats'
      | 'ring'
      | 'github'
      | 'managed'
      | 'tools'
      | 'usage'
      | 'setup'
      | 'appearance'
      | 'onExit'
    >
  > & {
    width?: number;
    height?: number;
    worktree?: CliConfig['worktree'];
    config?: Partial<CliConfig>;
  };

export const openShell = async ({
  width = 100,
  height = HEIGHT,
  worktree = NO_REPOSITORY,
  config,
  ...given
}: ShellOptions) => {
  let setup!: Awaited<ReturnType<typeof testRender>>;

  await act(async () => {
    setup = await testRender(
      <AppShell
        github={noGithub}
        tools={noTools}
        usage={usageFixture(() => [])}
        setup={setupFixture()}
        config={{
          environments: [],
          process_matchers: [],
          ai_usage: AI_USAGE_DEFAULTS,
          worktree,
          ...config,
        }}
        chats={noChats}
        ring={() => {}}
        managed={offline}
        appearance={{
          read: async () => undefined,
          choose: async () => {
            throw new Error('This fixture saves no theme.');
          },
        }}
        onExit={async () => {}}
        {...given}
      />,
      { width, height, exitOnCtrlC: false },
    );
  });

  // oxlint-disable-next-line visor/comments -- OpenTUI throws OutputBusy for a held frame
  // Read in the same step, before the window draws itself again and holds the frame.
  const drawn = async () => {
    let frame = '';

    await act(async () => {
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
      await setup.renderOnce();
      frame = setup.captureCharFrame();
    });

    return frame;
  };

  const until = async <T,>(ready: (frame: string) => T | undefined | false) => {
    for (
      let draw = 0;
      draw < DRAWS;
      draw += queryClient.isFetching() || queryClient.isMutating() ? 0 : 1
    ) {
      const found = ready(await drawn());

      if (found) return found;
    }

    throw new Error(`Never came up:\n${await drawn()}`);
  };

  const find = async (text: string) => {
    const rows = (await until((frame) => frame.includes(text) && frame)).split('\n');
    const row = rows.findIndex((line) => line.includes(text));

    return { row, column: Bun.stringWidth((rows[row] ?? '').split(text)[0] ?? '') };
  };

  const clickWith = async (text: string, button: MouseButton) => {
    const { column, row } = await find(text);

    await act(async () => setup.mockMouse.click(column, row, button));
  };

  const press = (key: string, modifiers?: { ctrl?: boolean; meta?: boolean; shift?: boolean }) =>
    act(async () => {
      const { promise, resolve } = Promise.withResolvers<unknown>();

      setup.renderer.keyInput.prependListener('keypress', resolve);
      setup.mockInput.pressKey(key, modifiers);
      await promise;
      setup.renderer.keyInput.off('keypress', resolve);
    });

  const type = (text: string) => act(async () => setup.mockInput.typeText(text));

  return {
    look: (way: 'focus' | 'blur') => act(async () => setup.renderer.emit(way)),
    resize: (columns: number, rows = HEIGHT) => act(async () => setup.resize(columns, rows)),
    frame: drawn,
    until,
    sees: (text: string) => until((frame) => frame.includes(text)),
    seesIn: (color: string, text: string) =>
      until(() =>
        setup
          .captureSpans()
          .lines.some((line) =>
            line.spans.some((span) => span.text.includes(text) && hexOf(span.fg) === color),
          ),
      ),
    gone: (text: string) => until((frame) => !frame.includes(text)),
    rowOf: async (text: string) => (await find(text)).row,
    press,
    type,
    searchFor: async (text: string) => {
      await press('/');
      await type(text);
    },
    enter: () => act(async () => setup.mockInput.pressEnter()),
    click: (text: string) => clickWith(text, MouseButtons.LEFT),
    rightClick: (text: string) => clickWith(text, MouseButtons.RIGHT),
    drag: async (text: string) => {
      const { column, row } = await find(text);

      await act(async () => setup.mockMouse.drag(column, row, column + text.length, row));
    },
    paste: (text: string) => act(async () => setup.mockInput.pasteBracketedText(text)),
    leave: async () => {
      await act(async () => setup.renderer.destroy());
      queryClient.clear();
    },
  };
};
