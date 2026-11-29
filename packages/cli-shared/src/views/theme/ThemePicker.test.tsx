import { afterEach, expect, mock, test } from 'bun:test';

import type { RGBA } from '@opentui/core';
import { testRender } from '@opentui/react/test-utils';
import { AppShell } from '@visor/cli-shared/app/AppShell';
import type { AppDefinition } from '@visor/cli-shared/app/definition';
import { sharedViews } from '@visor/cli-shared/app/views';
import { AI_USAGE_DEFAULTS } from '@visor/cli-shared/features/ai-usage/config';
import { managedClient } from '@visor/cli-shared/managed/client';
import { type AppearanceClient, useThemeStore } from '@visor/cli-shared/theme/appearance';
import { cliColors, currentColors, useHex } from '@visor/cli-shared/theme/colors';
import {
  type Appearance,
  BUILT_IN_THEMES,
  DEFAULT_APPEARANCE,
  type Theme,
} from '@visor/shared/appearance/themes';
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
  docker: { ready: async () => false, workspaces: async () => [] },
});

const toHex = (color: RGBA) =>
  `#${color
    .toInts()
    .slice(0, 3)
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;

// The picker on its own, as `Space t t` opens it, with Visor answering from a fixture.
const openPicker = async (appearance?: AppearanceClient, shown = definition) => {
  let setup!: Awaited<ReturnType<typeof testRender>>;

  // The shell reads the owner's appearance as it mounts; the read lands inside this act.
  await act(async () => {
    setup = await testRender(
      <AppShell
        definition={shown}
        config={{ environments: [], process_matchers: [], ai_usage: AI_USAGE_DEFAULTS }}
        managed={offline}
        appearance={appearance}
        initialView={{ name: shown === definition ? 'theme' : 'ai-usage' }}
        onExit={async () => {}}
      />,
      { width: 100, height: 30 },
    );
    await Bun.sleep(0);
  });

  cleanups.push(() => setup.renderer.destroy());

  // Visor's answers are mocks that settle at once, so one turn of the event loop lets them land.
  const frame = async () => {
    await act(() => Bun.sleep(0));
    await setup.renderOnce();

    return setup.captureCharFrame();
  };

  // The colour a line containing `text` draws it in.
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

  // The cursor starts on the theme in use, the last; up one is Solarized Light, the last built-in.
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
  expect(currentColors()).toEqual(cliColors(BUILT_IN_THEMES[0] as Theme));

  const after = await press('j', 'RETURN');

  expect(client.choose).toHaveBeenCalledWith('dracula');
  expect(after).toContain('Visor could not save the theme.');
  expect(currentColors()).toEqual(cliColors(BUILT_IN_THEMES[0] as Theme));
});

test('a new theme recolours a mounted view in place, without unmounting it or running its cleanup', async () => {
  const lifecycle = { mounts: 0, cleanups: 0 };

  // Stands in for a view doing work, such as Fresh start, that its cleanup would cancel.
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

  const { frame, colorOf } = await openPicker(undefined, working);

  expect(await frame()).toContain('Working');
  expect(toHex(colorOf('Working') as RGBA)).toBe(cliColors(BUILT_IN_THEMES[0] as Theme).primary);

  act(() => useThemeStore.getState().apply({ theme: 'dracula', custom: [] }));
  await frame();

  expect(toHex(colorOf('Working') as RGBA)).toBe(cliColors(dracula).primary);
  expect(lifecycle).toEqual({ mounts: 1, cleanups: 0 });
});
