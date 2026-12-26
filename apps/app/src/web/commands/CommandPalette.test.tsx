/** @vitest-environment happy-dom */
import { expect, it, mock } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import { useCommands } from '@visor/ui/commands/registry';
import { isMac } from '@visor/ui/keys/keymap';
import { PanelRight } from 'lucide-react';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { renderWebComponent } from '~/web/testing/render.fixture';

import {
  commandPaletteClient,
  commandPaletteDashboard,
  CommandPaletteFixture,
  commandPaletteRoutes,
  setCommandPaletteKeys,
} from './CommandPalette.fixture';

const find = (selector: string) => document.querySelector<HTMLElement>(selector);

const element = (selector: string) => {
  const found = find(selector);

  if (!found) throw new Error(`Nothing matches ${selector}.`);

  return found;
};

const waitForElement = (selector: string, present = true) =>
  waitFor(() => expect(Boolean(find(selector))).toBe(present));

const output = () => element('output').textContent;
const search = () => element('.command-palette-search input');

const renderPalette = async (
  extra: Pick<
    NonNullable<Parameters<typeof renderWebComponent>[1]>,
    'desktop' | 'handleRequest'
  > = {},
) => {
  setCommandPaletteKeys();
  // The fixture's commands mark the body, which outlasts a render.
  delete document.body.dataset.action;

  const view = await renderWebComponent(<CommandPaletteFixture />, {
    dashboard: commandPaletteDashboard,
    queryClient: commandPaletteClient(),
    route: '/chat',
    routes: commandPaletteRoutes,
    ...extra,
  });

  const opener = screen.getByRole('button', { name: 'Open palette' });

  const open = async () => {
    act(() => opener.focus());
    await view.user.click(opener);
    await waitForElement('.command-palette-search input');
    expect(document.activeElement).not.toBe(search());
    act(() => search().focus());
    await view.user.keyboard('{ArrowDown}');
    await waitForElement('.command-palette-list [data-focused]');
  };

  const chooseCategory = async (category: string) => {
    const button = [...document.querySelectorAll('.command-palette-filters button')].find(
      (item) => item.textContent?.toLowerCase() === category,
    );

    if (!(button instanceof HTMLElement)) throw new Error(`No ${category} filter.`);

    await view.user.click(button);
    await waitFor(() =>
      expect(
        element('.command-palette-filters [aria-checked=true]').textContent?.toLowerCase(),
      ).toBe(category),
    );
    act(() => search().focus());
  };

  return { ...view, open, chooseCategory };
};

it('filters real palette categories and opens the current match without activating stale results', async () => {
  const { user, open, chooseCategory } = await renderPalette();

  await open();
  expect(
    Array.from(
      document.querySelectorAll('[data-key^="chat:"] [slot=label]'),
      (node) => node.textContent,
    ),
  ).toEqual(['Conversation 7', 'Conversation 6', 'Conversation 5']);
  await chooseCategory('chats');
  await waitForElement('[data-key="chat:chat-0"]');
  expect(find('[data-key="ticket:PI-42"]')).toBeNull();
  await chooseCategory('all');
  await waitForElement('[data-key="chat:chat-0"]', false);
  await user.keyboard('Conversation 0');
  await waitForElement('[data-key="chat:chat-0"][data-focused]');
  await user.click(element('.command-palette-open'));
  await waitForElement('.command-palette-overlay', false);
  expect(output()).toBe('/chat/chat-0');

  await open();
  await chooseCategory('tickets');
  await user.keyboard('pi-42');
  await waitForElement('[data-key="ticket:PI-42"][data-focused]');
  await user.keyboard('{Enter}');
  await waitForElement('.command-palette-overlay', false);
  expect(output()).toBe('/work/PI-42');

  await open();
  await chooseCategory('projects');
  await user.keyboard('not-a-match');
  await waitForElement('.command-palette-empty');
  expect(find('.command-palette-open[disabled]')).not.toBeNull();
  await user.keyboard('{Enter}');
  expect(find('.command-palette-overlay')).not.toBeNull();
  await user.type(search(), 'Visor project', {
    initialSelectionStart: 0,
    initialSelectionEnd: 'not-a-match'.length,
  });
  await waitForElement('[data-key="project:/workspace/pi"][data-focused]');
  await user.click(element('.command-palette-open'));
  await waitForElement('.command-palette-overlay', false);
  expect(output()).toBe('/work?project=%2Fworkspace%2Fpi');

  await open();
  await user.keyboard('Work');
  await waitForElement('[data-key="view-work"]');
  await user.click(element('[data-key="view-work"]'));
  await waitForElement('.command-palette-overlay', false);
  expect(output()).toBe('/work');
});

it('searches Jira and GitHub from their chips and from All, and opens what they find', async () => {
  const { user, open, chooseCategory } = await renderPalette();

  await open();
  await chooseCategory('jira');
  expect(element('.command-palette-empty').textContent).toBe('Type to search Jira.');
  await user.keyboard('palette');
  await waitForElement('[data-key="jira:PROJ-77"][data-focused]');
  expect(find('[data-key^="github:"]')).toBeNull();
  await user.keyboard('{Enter}');
  await waitForElement('.command-palette-overlay', false);
  expect(output()).toBe('/jira/PROJ-77');

  await open();
  await user.keyboard('palette');
  await waitForElement('[data-key="jira:PROJ-77"]');
  await waitForElement('[data-key="github:example/site#12"]');
  expect(
    Array.from(
      document.querySelectorAll('.command-palette-section header'),
      (node) => node.textContent,
    ).slice(-2),
  ).toEqual(['Jira', 'GitHub']);
  await chooseCategory('github');
  await waitForElement('[data-key="github:example/site#12"][data-focused]');
  await user.click(element('.command-palette-open'));
  await waitForElement('.command-palette-overlay', false);
  expect(output()).toBe('/github/example/site/pull/12');
});

it('opens from its app shortcut with the prompt focused and the first result ready for Enter', async () => {
  const { user } = await renderPalette();
  const modifier = isMac() ? 'Meta' : 'Control';

  await user.keyboard(`{${modifier}>}p{/${modifier}}`);
  await waitFor(() => expect(document.activeElement).toBe(search()));
  await user.keyboard('{Enter}');
  await waitFor(() => expect(output()).toBe('/chat/chat-7'));
  await waitForElement('.command-palette-overlay', false);
});

it('a pane key works from a row that has its own use for the key', async () => {
  const moved = mock(() => {});
  const opened = mock(() => {});

  const Rows = () => {
    useCommands([
      {
        id: 'right',
        label: 'Right',
        icon: PanelRight,
        keys: 'panes.focus-right',
        early: true,
        run: moved,
      },
    ]);

    return (
      <button
        type="button"
        onKeyDown={(event) => {
          event.stopPropagation();
          opened();
        }}
      >
        A row
      </button>
    );
  };

  const { user } = await renderWebComponent(
    <>
      <CommandPaletteFixture />
      <Rows />
    </>,
    {
      dashboard: commandPaletteDashboard,
      queryClient: commandPaletteClient(),
      route: '/chat',
      routes: commandPaletteRoutes,
    },
  );

  act(() => screen.getByRole('button', { name: 'A row' }).focus());
  await user.keyboard('{Control>}{Alt>}{ArrowRight}{/Alt}{/Control}');
  expect(moved).toHaveBeenCalledTimes(1);
});

it('lists other instances and switches to one from the palette', async () => {
  const switched: unknown[][] = [];
  const tower = 'https://tower.example.com';

  const { user, open } = await renderPalette({
    desktop: fakeDesktopBridge({
      instances: [
        { name: 'This Mac', url: window.location.origin },
        { name: 'Tower', url: tower },
      ],
      switchInstance: (...args) => switched.push(args),
    }),
    handleRequest: (request) =>
      new URL(request.url).pathname === '/api/link/sign-in'
        ? Response.json({
            url: `${tower}/api/auth/linked?claim=abc`,
            from: window.location.origin,
          })
        : undefined,
  });

  await open();
  await user.keyboard('Tower');
  await waitForElement(`[data-key="instance:${tower}"][data-focused]`);
  await user.keyboard('{Enter}');
  await waitForElement('.command-palette-overlay', false);
  await waitFor(() => expect(switched).toEqual([[tower, '/api/auth/linked?claim=abc']]));
});
