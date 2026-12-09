/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { act, screen, waitFor, within } from '@testing-library/react';
import {
  BUILT_IN_THEMES,
  contrast,
  mixHex,
  readablePalette,
} from '@visor/shared/appearance/themes';
import type { Ticket } from '@visor/shared/chats/ticket';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';
import { PROJECT_COLORS } from '@visor/shared/projects/projects';
import type { Project } from '@visor/shared/projects/projects';

import { setProjectFolded } from '~/web/preferences/layout';
import { renderWebComponent } from '~/web/testing/render.fixture';
import { useLinkedItems } from '~/web/tickets/linked-items';
import { itemNeed } from '~/web/tickets/needs-you';
import { PriorityList } from '~/web/tickets/PriorityList';

import { ProjectList } from './ProjectList';

// Real-pointer hover and the badge's fit at the sidebar's width are in ProjectWorking.browser.ts.

const site: Project = { path: '/repos/site', name: 'site', color: 'blue', icon: 'terminal' };
const plain: Project = { path: '/repos/plain', name: 'plain' };

const chat = (key: string, repository?: string, running = true): Ticket => ({
  ...generalTicket,
  key,
  kind: 'chat',
  summary: `Chat ${key}`,
  status: running ? 'running' : 'waiting',
  repository,
});

afterEach(() => setProjectFolded(site.path, false));

const banner = (name: string) => {
  const group = screen.getByRole('region', { name });
  const row = group.querySelector<HTMLElement>('.project-row');

  if (!row) throw new Error(`The ${name} banner is missing.`);

  return row;
};

type RenderOptions = {
  selected?: string;
  excluded?: ReadonlySet<string>;
  shownAbove?: ReadonlySet<string>;
};

const renderProjects = (
  chats: Ticket[],
  { selected = '', excluded, shownAbove }: RenderOptions = {},
) =>
  renderWebComponent(
    <ProjectList
      projects={[site, plain]}
      chats={chats}
      selected={selected}
      excluded={excluded}
      shownAbove={shownAbove}
      onSelect={() => {}}
    />,
    { dashboard: { ...dashboard, projects: [site, plain], chats } },
  );

it("lists an open project's running chats under it, with no count on its banner", async () => {
  await renderProjects([chat('a', site.path), chat('b', site.path, false)]);

  const row = banner('site');

  expect(row.dataset.working).toBeUndefined();
  expect(row.querySelector('.project-working')).toBeNull();
  expect(within(screen.getByRole('region', { name: 'site' })).getByText('Chat a')).toBeDefined();
});

it("counts a folded project's running chats on its banner, those Working lists apart too", async () => {
  const chats = [chat('a', site.path), chat('b', site.path), chat('c', site.path, false)];

  act(() => setProjectFolded(site.path, true));
  await renderProjects(chats, { excluded: new Set(['b']) });

  const row = banner('site');

  expect(row.dataset.working).toBe('true');
  expect(row.querySelector('.project-working')?.textContent).toBe('2 working2 chats working');
  expect(within(row).getByText('2 chats working').className).toBe('sr-only');
  expect(row.querySelector('.project-working .spin')).not.toBeNull();
  expect(row.querySelector('.project-working .working-pet')).toBeNull();
});

it('skips peeking the open chat under a folded project when Working shows it above', async () => {
  const chats = [chat('a', site.path), chat('b', site.path, false)];

  act(() => setProjectFolded(site.path, true));

  const first = await renderProjects(chats, { selected: 'a', shownAbove: new Set(['a']) });

  expect(within(screen.getByRole('region', { name: 'site' })).queryByText('Chat a')).toBeNull();
  first.unmount();

  const second = await renderProjects(chats, { selected: 'a' });

  expect(within(screen.getByRole('region', { name: 'site' })).getByText('Chat a')).toBeDefined();
  second.unmount();

  await renderProjects(chats, { selected: 'b', shownAbove: new Set(['a']) });
  expect(within(screen.getByRole('region', { name: 'site' })).getByText('Chat b')).toBeDefined();
});

it('softens the open chat under an expanded project when Working shows it above', async () => {
  const chats = [chat('a', site.path)];

  const first = await renderProjects(chats, { selected: 'a', shownAbove: new Set(['a']) });

  const duplicate = within(screen.getByRole('region', { name: 'site' })).getByRole('row', {
    name: 'Chat a',
  });

  expect(duplicate.classList.contains('selected')).toBe(true);
  expect(duplicate.classList.contains('chat-item-also-above')).toBe(true);
  first.unmount();

  await renderProjects(chats, { selected: 'a' });

  const solo = within(screen.getByRole('region', { name: 'site' })).getByRole('row', {
    name: 'Chat a',
  });

  expect(solo.classList.contains('selected')).toBe(true);
  expect(solo.classList.contains('chat-item-also-above')).toBe(false);
});

it('says one chat in the singular', async () => {
  act(() => setProjectFolded(site.path, true));
  await renderProjects([chat('a', site.path), chat('b', plain.path, false)]);

  expect(within(banner('site')).getByText('1 chat working')).toBeDefined();
  expect(banner('site').querySelector('.project-working')?.textContent).toBe(
    '1 working1 chat working',
  );
});

it('leaves a project with nothing running as it was', async () => {
  await renderProjects([chat('a', site.path), chat('b', plain.path, false)]);

  const row = banner('plain');

  expect(row.dataset.working).toBeUndefined();
  expect(row.querySelector('.project-working')).toBeNull();
  expect(within(row).getByRole('button', { name: 'New chat in plain' })).toBeDefined();
  expect(within(row).getByRole('button', { name: 'More actions for plain' })).toBeDefined();
});

// The popover keeps its menu out of the accessibility tree until it has placed it.
const menu = () => document.querySelector('[role="menu"][aria-label="site actions"]');

it('keeps the buttons the count stands in for in the tab order, and marks an open menu', async () => {
  act(() => setProjectFolded(site.path, true));

  const { user } = await renderProjects([chat('a', site.path)]);
  const row = banner('site');

  act(() => within(row).getByRole('button', { name: 'site' }).focus());
  await user.tab();
  expect(document.activeElement).toBe(
    within(row).getByRole('button', { name: 'New chat in site' }),
  );
  await user.tab();
  expect(document.activeElement).toBe(
    within(row).getByRole('button', { name: 'More actions for site' }),
  );

  expect(row.dataset.menuOpen).toBeUndefined();
  await user.keyboard('{Enter}');
  await waitFor(() => expect(menu()).not.toBeNull());
  expect(row.dataset.menuOpen).toBe('true');
  await user.keyboard('{Escape}');
  await waitFor(() => expect(menu()).toBeNull());
  expect(row.dataset.menuOpen).toBeUndefined();
});

const Working = ({ chats }: { chats: Ticket[] }) => {
  const remote = useLinkedItems();

  return (
    <PriorityList
      working={[...chats, ...remote.working].map(itemNeed)}
      selected="a"
      onSelect={() => {}}
    />
  );
};

const workingRow = (summary: string) => {
  const row = within(screen.getByRole('grid', { name: 'Working' }))
    .getAllByRole('row')
    .find((item) => item.textContent?.includes(summary));

  if (!row) throw new Error(`The ${summary} row is missing.`);

  return row;
};

it("marks each Working chat with its project's icon, and tints those of coloured ones", async () => {
  const chats = [chat('a', site.path), chat('b', plain.path), chat('c')];

  await renderWebComponent(<Working chats={chats} />, {
    dashboard: { ...dashboard, projects: [site, plain], chats },
  });

  const coloured = workingRow('Chat a');
  const uncoloured = workingRow('Chat b');
  const none = workingRow('Chat c');
  const grid = within(screen.getByRole('grid', { name: 'Working' }));

  // The row's own name says the project, since a screen reader reads that and not what's in it.
  expect(grid.getByRole('row', { name: 'Chat a, in site' })).toBe(coloured);
  expect(grid.getByRole('row', { name: 'Chat b, in plain' })).toBe(uncoloured);
  expect(grid.getByRole('row', { name: 'Chat c' })).toBe(none);

  expect(within(coloured).getByRole('img', { name: 'site' })).toBeDefined();
  expect(coloured.classList.contains('chat-item-tinted')).toBe(true);
  expect(coloured.classList.contains('selected')).toBe(true);
  expect(coloured.style.getPropertyValue('--project-color')).toBe('var(--blue)');

  expect(within(uncoloured).getByRole('img', { name: 'plain' })).toBeDefined();
  expect(uncoloured.classList.contains('chat-item-tinted')).toBe(false);

  expect(none.querySelector('.chat-project')).toBeNull();
  expect(none.classList.contains('chat-item-tinted')).toBe(false);
  expect(none.style.getPropertyValue('--project-color')).toBe('');
});

// chat.css draws the count's words in --text on a 10% teal pill, over a banner that's the sidebar or
// a 12% tint of the project's colour.
it("keeps the count's words at AA on every banner of every built-in theme", () => {
  const failures = BUILT_IN_THEMES.flatMap((theme) => {
    const palette = readablePalette(theme);

    return PROJECT_COLORS.flatMap((color) => {
      const banner =
        color === 'default' ? palette.sidebar : mixHex(palette.sidebar, palette[color], 0.12);

      const ratio = contrast(palette.text, mixHex(banner, palette.teal, 0.1));

      return ratio >= 4.5 ? [] : [`${theme.id} ${color}: ${ratio.toFixed(2)}`];
    });
  });

  expect(failures).toEqual([]);
});

it("lists a chat in one of a project's worktrees under the project, and a chosen directory as its own", async () => {
  await renderProjects([
    {
      ...chat('worktree', site.path),
      workspace: '/repos/site.worktrees/PROJ-5334',
      branch: 'PROJ-5334-settings-update',
      workspaceMode: 'worktree',
    },
    { ...chat('homelab', '/home/owner/homelab'), plainFolder: true },
  ]);

  expect(
    within(screen.getByRole('region', { name: 'site' })).getByText('Chat worktree'),
  ).toBeDefined();
  expect(screen.queryByRole('region', { name: 'PROJ-5334' })).toBeNull();
  expect(
    within(screen.getByRole('region', { name: 'homelab' })).getByText('Chat homelab'),
  ).toBeDefined();
});
