/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { Toasts } from '@visor/ui/toasts/Toasts';
import type { FC } from 'react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { gitBackend } from './git-backend.fixture';
import { hugeCommit } from './git-graph.fixture';
import { ChatPanel, CodePanel, opened } from './GitPanel.fixture';

const open = async (Panel: FC = CodePanel, options: Parameters<typeof gitBackend>[0] = {}) => {
  const backend = gitBackend(options);

  opened.length = 0;

  const view = await renderWebComponent(
    <ContextMenuProvider>
      <Panel />
      <Toasts />
    </ContextMenuProvider>,
    { handleRequest: backend.handle },
  );

  const panel = within(await screen.findByRole('complementary', { name: 'Git' }));

  await panel.findByRole('tab', { name: /Changes/ });

  return { ...view, backend, panel };
};

type Opened = Awaited<ReturnType<typeof open>>;

const actions = ({ backend }: Opened) =>
  backend.requests.filter(({ path }) => path === '/api/git/action').map(({ body }) => body);

const asked = ({ backend }: Opened, path: string) =>
  backend.requests.find((request) => request.path === path)?.body;

const moreActions = async (view: Opened) => {
  await view.user.click(view.panel.getByRole('button', { name: 'More Git actions' }));

  return within(await screen.findByRole('menu'));
};

it('a file staged from the list moves to Staged without a preview', async () => {
  const view = await open();

  await view.user.click(view.panel.getByRole('button', { name: 'As a list' }));

  const unstaged = within(await screen.findByRole('grid', { name: 'Unstaged files' }));

  await view.user.click(
    within(unstaged.getByRole('row', { name: /index\.html/ })).getByRole('button', {
      name: 'Stage',
    }),
  );
  await waitFor(() =>
    within(screen.getByRole('grid', { name: 'Staged files' })).getByRole('row', {
      name: /index\.html/,
    }),
  );
  expect(actions(view)).toEqual([
    { action: { kind: 'stage', selection: { paths: ['index.html'] } }, override: false },
  ]);
  expect(view.backend.requests.some(({ path }) => path === '/api/git/preview')).toBe(false);
});

it("discarding asks first, saying what it loses, and sends the preview's token", async () => {
  const view = await open();

  await view.user.click(view.panel.getByRole('button', { name: 'As a list' }));
  await view.user.click(
    await screen.findByRole('button', { name: 'Discard changes to index.html' }),
  );

  const confirm = await screen.findByRole('alertdialog', { name: 'Discard changes?' });

  await within(confirm).findByRole('region', { name: 'It would lose' });
  expect(actions(view)).toEqual([]);
  await view.user.click(within(confirm).getByRole('button', { name: 'Discard changes' }));
  await waitFor(() =>
    expect(actions(view)).toEqual([
      {
        action: { kind: 'discard', selection: { paths: ['index.html'] } },
        confirm: 'confirm-token',
        override: false,
      },
    ]),
  );
});

it('a pull whose branches diverged offers the rebase and merge the server suggests', async () => {
  const view = await open();

  await view.user.click((await moreActions(view)).getByRole('menuitem', { name: 'Pull' }));

  const confirm = within(await screen.findByRole('alertdialog', { name: 'Pull?' }));

  await confirm.findByText(/have both moved on/);
  expect(confirm.queryByRole('button', { name: 'Pull' })).toBeNull();
  expect(confirm.getByRole('button', { name: 'Rebase onto upstream' })).toBeTruthy();
  expect(confirm.getByRole('button', { name: 'Merge upstream' })).toBeTruthy();
});

it("a branch with all of main can't rebase onto it", async () => {
  const view = await open();
  const menu = await moreActions(view);

  expect(
    menu.getByRole('menuitem', { name: 'Rebase onto main' }).getAttribute('aria-disabled'),
  ).toBe('true');
});

it('a rebase that ran offers Undo, which asks the server to undo it', async () => {
  const view = await open(CodePanel, { status: { main: { name: 'main', ahead: 2, behind: 1 } } });

  await view.user.click(
    (await moreActions(view)).getByRole('menuitem', { name: 'Rebase onto main' }),
  );
  await view.user.click(
    within(await screen.findByRole('alertdialog', { name: 'Rebase?' })).getByRole('button', {
      name: 'Rebase',
    }),
  );
  await view.user.click(await screen.findByRole('button', { name: 'Undo' }));
  await waitFor(() =>
    expect(asked(view, '/api/git/undo')).toEqual({ id: 'undo-1', override: false }),
  );
});

it('a merge stopped on conflicts waits for them, and Visor can be asked to resolve them', async () => {
  const view = await open(CodePanel, { stopped: true });
  const conflicts = within(await view.panel.findByRole('region', { name: 'Conflicts' }));

  expect(conflicts.getByRole('button', { name: 'Continue' }).hasAttribute('disabled')).toBe(true);
  await view.user.click(conflicts.getByRole('button', { name: 'Ask Visor to resolve' }));
  await waitFor(() => expect(asked(view, '/api/git/ask')).toEqual({ intent: 'resolve' }));
  await waitFor(() => expect(opened.at(-1)).toBe('chat:TEST-431'));
});

it('a clean checkout says so in a line, links its history, and keeps commit controls disabled', async () => {
  const backend = gitBackend({ status: { staged: [], unstaged: [] } });

  const { user } = await renderWebComponent(
    <ContextMenuProvider>
      <CodePanel />
    </ContextMenuProvider>,
    { handleRequest: backend.handle },
  );

  const panel = within(await screen.findByRole('complementary', { name: 'Git' }));
  const disabled = (name: string) => panel.getByRole('button', { name }).hasAttribute('disabled');

  await panel.findByRole('heading', { name: 'No changes' });
  expect(panel.getByRole('textbox', { name: 'Commit message' })).toBeTruthy();
  expect(disabled('Generate commit message')).toBe(true);
  expect(disabled('Ask Visor to commit')).toBe(true);
  expect(disabled('Commit')).toBe(true);
  expect(panel.queryByRole('group', { name: 'Show changes as' })).toBeNull();

  await user.click(panel.getByRole('button', { name: 'View history' }));
  await waitFor(() =>
    expect(panel.getByRole('tab', { name: 'History' }).getAttribute('aria-selected')).toBe('true'),
  );
});

it("Against a commit finds one pages back by the server's search, reading history until it comes", async () => {
  const view = await open(ChatPanel, { huge: true });
  const deep = hugeCommit(650);

  await view.user.click(view.panel.getByRole('button', { name: /Working tree/ }));
  await view.user.click(await screen.findByRole('option', { name: 'Against a commit…' }));

  const picker = within(await screen.findByRole('dialog', { name: 'Compare against a commit' }));

  await view.user.type(picker.getByRole('searchbox', { name: 'Search commits' }), deep.id);
  await waitFor(() =>
    expect(picker.getAllByRole('option').map((option) => option.textContent)).toEqual([
      expect.stringContaining(deep.id.slice(0, 7)),
    ]),
  );
  await waitFor(() =>
    expect(view.backend.graphPages.some((search) => search.includes(`query=${deep.id}`))).toBe(
      true,
    ),
  );
});
