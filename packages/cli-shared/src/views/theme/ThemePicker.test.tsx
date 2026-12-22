import { afterEach, expect, mock, test } from 'bun:test';

import type { RGBA } from '@opentui/core';
import { testRender } from '@opentui/react/test-utils';
import { AppShell } from '@visor/cli-shared/app/AppShell';
import type { AppDefinition } from '@visor/cli-shared/app/definition';
import { sharedViews } from '@visor/cli-shared/app/views';
import { noChats } from '@visor/cli-shared/chat/backend/backend.fixture';
import { AI_USAGE_DEFAULTS } from '@visor/cli-shared/features/ai-usage/config';
import { noGithub } from '@visor/cli-shared/features/github/client.fixture';
import { managedClient } from '@visor/cli-shared/managed/client';
import { useThemeStore } from '@visor/cli-shared/theme/appearance';
import type { AppearanceClient } from '@visor/cli-shared/theme/appearance';
import { cliColors, currentColors, useHex } from '@visor/cli-shared/theme/colors';
import { BUILT_IN_THEMES, DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import type { Appearance, Theme } from '@visor/shared/appearance/themes';
import { act, useEffect } from 'react';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) act(cleanup);

  useThemeStore.getState().apply(DEFAULT_APPEARANCE);
  useThemeStore.setState({ appearance: undefined });
});

const dracula = BUILT_IN_THEMES.find((theme) => theme.id === 'dracula') as Theme;
const mine: Theme = { ...dracula, id: 'custom-mine', name: 'Mine' };

const definition: AppDefinition = {
  sections: [],
  views: sharedViews,
  worktree: { label: 'Worktree' },
};

const offline = managedClient({
  select: async () => ({ name: 'fixture', services: [], launches: () => [] }),
  run: async () => ({ ok: false, error: 'This test runs no managed commands.' }),
  docker: {
    ready: async () => false,
    workspaces: async () => [],
    run: async () => {
      throw new Error('This fixture runs no Docker.');
    },
  },
});

const unanswered: AppearanceClient = {
  read: async () => undefined,
  choose: async () => {
    throw new Error('Visor backend is not running.');
  },
};

const toHex = (color: RGBA) =>
  `#${color
    .toInts()
    .slice(0, 3)
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;

const openPicker = async (appearance: AppearanceClient, shown = definition) => {
  const asked: Promise<unknown>[] = [];

  const ask = <T,>(answer: Promise<T>) => {
    asked.push(answer);

    return answer;
  };

  const tracked: AppearanceClient = {
    read: () => ask(appearance.read()),
    choose: (theme) => ask(appearance.choose(theme)),
  };

  let setup!: Awaited<ReturnType<typeof testRender>>;

  await act(async () => {
    setup = await testRender(
      <AppShell
        github={noGithub}
        definition={shown}
        chats={noChats}
        ring={() => {}}
        config={{ environments: [], process_matchers: [], ai_usage: AI_USAGE_DEFAULTS }}
        managed={offline}
        appearance={tracked}
        initialView={{ name: shown === definition ? 'theme' : 'ai-usage' }}
        onExit={async () => {}}
      />,
      { width: 100, height: 30 },
    );
  });

  cleanups.push(() => setup.renderer.destroy());

  const frame = async () => {
    await act(async () => {
      await Promise.allSettled(asked.splice(0));
    });
    await setup.renderOnce();

    return setup.captureCharFrame();
  };

  const colorOf = (text: string) =>
    setup
      .captureSpans()
      .lines.flatMap((line) => line.spans)
      .find((span) => span.text.includes(text))?.fg;

  const press = async (...keys: string[]) => {
    for (const key of keys) act(() => setup.mockInput.pressKey(key));

    return frame();
  };

  return { setup, frame, colorOf, press };
};

test("wears the owner's custom theme from Visor and saves another, which both then wear", async () => {
  let saved: Appearance = { theme: 'custom-mine', custom: [mine] };

  const client = {
    read: mock(async () => saved),
    choose: mock(async (theme: string) => {
      saved = { ...saved, theme };

      return saved;
    }),
  };

  const { frame, colorOf, press } = await openPicker(client);
  const before = await frame();

  expect(client.read).toHaveBeenCalledTimes(1);
  expect(currentColors()).toEqual(cliColors(dracula));
  expect(before).toContain('Mine');
  expect(before).toMatch(/Mine.*in use/);
  expect(toHex(colorOf('Theme') as RGBA)).toBe(currentColors().blue);

  const after = await press('k', 'RETURN');

  expect(client.choose).toHaveBeenCalledWith('solarized-light');
  expect(useThemeStore.getState().appearance?.theme).toBe('solarized-light');
  expect(after).toMatch(/Solarized Light.*in use/);
  expect(after).toContain('Visor wears Solarized Light.');
  expect(toHex(colorOf('Theme') as RGBA)).toBe(currentColors().blue);
  expect(currentColors().blue).not.toBe(cliColors(dracula).blue);
});

test('stays in One Dark when Visor is not answering, and says the theme cannot be saved', async () => {
  const client = {
    read: mock(async () => undefined),
    choose: mock(async (): Promise<Appearance> => {
      throw new Error('Visor backend is not running.');
    }),
  };

  const { frame, press } = await openPicker(client);

  expect(await frame()).toContain('Visor is not answering');
  expect(currentColors()).toEqual(cliColors(BUILT_IN_THEMES[0]));

  const after = await press('j', 'RETURN');

  expect(client.choose).toHaveBeenCalledWith('dracula');
  expect(after).toContain('Visor could not save the theme.');
  expect(currentColors()).toEqual(cliColors(BUILT_IN_THEMES[0]));
});

test('a new theme recolours a mounted view in place, without unmounting it or running its cleanup', async () => {
  const lifecycle = { mounts: 0, cleanups: 0 };

  const Working = () => {
    const hex = useHex();

    useEffect(() => {
      lifecycle.mounts += 1;

      return () => {
        lifecycle.cleanups += 1;
      };
    }, []);

    return <text fg={hex.primary}>Working</text>;
  };

  const working: AppDefinition = {
    ...definition,
    views: { ...sharedViews, 'ai-usage': { render: () => <Working /> } },
  };

  const { frame, colorOf } = await openPicker(unanswered, working);

  expect(await frame()).toContain('Working');
  expect(toHex(colorOf('Working') as RGBA)).toBe(cliColors(BUILT_IN_THEMES[0]).primary);

  act(() => useThemeStore.getState().apply({ theme: 'dracula', custom: [] }));
  await frame();

  expect(toHex(colorOf('Working') as RGBA)).toBe(cliColors(dracula).primary);
  expect(lifecycle).toEqual({ mounts: 1, cleanups: 0 });
});
