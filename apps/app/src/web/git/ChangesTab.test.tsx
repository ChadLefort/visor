/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { GitAction, GitStatus } from '@visor/shared/git/git';
import { renderComponent } from '@visor/testing/render.fixture';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { Button } from '@visor/ui/controls/controls';
import { COLLECTION } from '@visor/ui/vim/dom';

import { bulkChangeMenu, changeMenu } from './change-menu';
import { changesLayout } from './changes-layout';
import { ChangesBar, ChangesTab, ScopeChanges } from './ChangesTab';
import { fixtureStatus } from './git-backend.fixture';

const TOGGLE = /^Mac/i.test(navigator.platform) ? 'Meta' : 'Control';

const threeUnstaged = (): GitStatus =>
  fixtureStatus({
    staged: [
      { path: 'src/a.ts', change: 'added', added: 2, removed: 0 },
      { path: 'src/b.ts', change: 'modified', added: 1, removed: 1 },
    ],
    unstaged: [
      { path: 'index.html', change: 'modified', added: 1, removed: 1 },
      { path: 'notes.md', change: 'untracked' },
      { path: 'style.css', change: 'modified', added: 3, removed: 0 },
    ],
  });

const renderList = (
  status = threeUnstaged(),
  run: (action: GitAction) => unknown = (action) =>
    action.kind === 'discard' ? undefined : { outcome: 'done', message: 'ok' },
) => {
  changesLayout.setState({ layout: 'list' });

  const opened: { path: string; side: string }[] = [];
  const actions: GitAction[] = [];

  const handleRun = (action: GitAction) => {
    actions.push(action);

    return run(action);
  };

  const ui = (nextStatus: GitStatus) => (
    <ContextMenuProvider>
      <ChangesTab
        status={nextStatus}
        run={handleRun}
        onOpen={(path, side) => opened.push({ path, side })}
        onHistory={() => {}}
      />
    </ContextMenuProvider>
  );

  const rendered = renderComponent(ui(status));

  return {
    ...rendered,
    opened,
    actions,
    rerenderStatus: (nextStatus: GitStatus) => rendered.rerender(ui(nextStatus)),
  };
};

const grid = (name: 'Staged files' | 'Unstaged files') => screen.getByRole('grid', { name });

const rowIn = (name: 'Staged files' | 'Unstaged files', text: string) => {
  const found = within(grid(name))
    .getAllByRole('row')
    .find((row) => row.dataset.key === text);

  if (!found) throw new Error(`Missing row ${text} in ${name}`);

  return found;
};

const pickedKeys = (name: 'Staged files' | 'Unstaged files') => {
  const list = grid(name);

  if (list.hasAttribute('data-opened')) return [];

  return within(list)
    .getAllByRole('row')
    .filter((row) => row.getAttribute('aria-selected') === 'true')
    .map((row) => row.dataset.key);
};

const menuLabels = () =>
  screen
    .getAllByRole('menuitem')
    .map((item) => item.querySelector('[slot="label"]')?.textContent ?? item.textContent?.trim());

test('ChangesBar moves focus across its controls with arrow keys and toggles layout cleanly', async () => {
  changesLayout.setState({ layout: 'tree' });

  const { user } = renderComponent(
    <ChangesBar leading={<Button className="button">Working tree</Button>} />,
  );

  const compare = screen.getByRole('button', { name: 'Working tree' });
  const tree = screen.getByRole('button', { name: 'As a tree' });
  const list = screen.getByRole('button', { name: 'As a list' });

  expect(tree.getAttribute('aria-pressed')).toBe('true');
  expect(list.getAttribute('aria-pressed')).toBe('false');

  compare.focus();
  await user.keyboard('{ArrowRight}');
  expect(document.activeElement).toBe(tree);

  await user.keyboard('{ArrowRight}');
  expect(document.activeElement).toBe(list);

  await user.click(list);
  expect(changesLayout.getState().layout).toBe('list');
  expect(list.getAttribute('aria-pressed')).toBe('true');
  expect(tree.getAttribute('aria-pressed')).toBe('false');

  await user.click(list);
  expect(changesLayout.getState().layout).toBe('list');
  expect(list.getAttribute('aria-pressed')).toBe('true');
});

test('ChangesBar keeps its layout toggles owned by the toolbar rather than a Vim collection', () => {
  changesLayout.setState({ layout: 'tree' });

  renderComponent(<ChangesBar leading={<Button className="button">Working tree</Button>} />);

  const toolbar = screen.getByRole('toolbar', { name: 'Changes view' });
  const group = screen.getByRole('group', { name: 'Show changes as' });
  const compare = screen.getByRole('button', { name: 'Working tree' });
  const tree = screen.getByRole('button', { name: 'As a tree' });
  const list = screen.getByRole('button', { name: 'As a list' });

  expect(toolbar.contains(group)).toBe(true);
  expect(compare.closest(COLLECTION)).toBeNull();
  expect(tree.closest(COLLECTION)).toBeNull();
  expect(list.closest(COLLECTION)).toBeNull();
});

test('plain click opens a file cleanly while Cmd/Ctrl+Click, Shift+Click and Shift+Arrow multi-select without opening', async () => {
  const { user, opened } = renderList();

  expect(screen.getByRole('button', { name: 'Open the diff of index.html' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'View notes.md' })).toBeTruthy();

  await user.click(rowIn('Unstaged files', 'index.html'));
  expect(opened).toEqual([{ path: 'index.html', side: 'unstaged' }]);
  expect(pickedKeys('Unstaged files')).toEqual([]);
  expect(screen.queryByRole('group', { name: 'Selected files' })).toBeNull();

  await user.keyboard('{Shift>}');
  await user.click(rowIn('Unstaged files', 'style.css'));
  await user.keyboard('{/Shift}');

  await waitFor(() =>
    expect(pickedKeys('Unstaged files')).toEqual(['index.html', 'notes.md', 'style.css']),
  );
  expect(opened).toHaveLength(1);
  expect(screen.getByRole('group', { name: 'Selected files' }).textContent).toContain('3 selected');

  await user.keyboard(`{${TOGGLE}>}`);
  await user.click(rowIn('Unstaged files', 'notes.md'));
  await user.keyboard(`{/${TOGGLE}}`);

  await waitFor(() => expect(pickedKeys('Unstaged files')).toEqual(['index.html', 'style.css']));
  expect(opened).toHaveLength(1);

  await user.keyboard('{Escape}');
  await waitFor(() => expect(pickedKeys('Unstaged files')).toEqual([]));
  expect(screen.queryByRole('group', { name: 'Selected files' })).toBeNull();

  await user.click(rowIn('Unstaged files', 'index.html'));
  await user.keyboard('{Shift>}{ArrowDown}{/Shift}');
  await waitFor(() => expect(pickedKeys('Unstaged files')).toEqual(['index.html', 'notes.md']));
  expect(opened).toHaveLength(2);
});

test('selection bar and row buttons run bulk actions on selected rows while keeping unselected row actions scoped', async () => {
  const { user, actions } = renderList();

  await user.keyboard(`{${TOGGLE}>}`);
  await user.click(rowIn('Unstaged files', 'index.html'));
  await user.click(rowIn('Unstaged files', 'notes.md'));
  await user.keyboard(`{/${TOGGLE}}`);
  await waitFor(() => expect(pickedKeys('Unstaged files')).toEqual(['index.html', 'notes.md']));

  await user.click(
    within(rowIn('Unstaged files', 'style.css')).getByRole('button', { name: 'Stage' }),
  );
  expect(actions).toEqual([{ kind: 'stage', selection: { paths: ['style.css'] } }]);
  expect(pickedKeys('Unstaged files')).toEqual(['index.html', 'notes.md']);

  await user.click(
    within(rowIn('Unstaged files', 'index.html')).getByRole('button', { name: 'Stage 2' }),
  );
  expect(actions.at(-1)).toEqual({
    kind: 'stage',
    selection: { paths: ['index.html', 'notes.md'] },
  });
  await waitFor(() => expect(pickedKeys('Unstaged files')).toEqual([]));

  await user.keyboard(`{${TOGGLE}>}`);
  await user.click(rowIn('Staged files', 'src/a.ts'));
  await user.click(rowIn('Staged files', 'src/b.ts'));
  await user.keyboard(`{/${TOGGLE}}`);
  await waitFor(() => expect(pickedKeys('Staged files')).toEqual(['src/a.ts', 'src/b.ts']));

  const bar = screen.getByRole('group', { name: 'Selected files' });

  await user.click(within(bar).getByRole('button', { name: 'Unstage' }));
  expect(actions.at(-1)).toEqual({
    kind: 'unstage',
    selection: { paths: ['src/a.ts', 'src/b.ts'] },
  });
  await waitFor(() => expect(pickedKeys('Staged files')).toEqual([]));
});

test('context menu shows bulk labels for multi-selected rows and clears selection on unselected right-click', async () => {
  const status = threeUnstaged();
  const { user, actions, rerenderStatus } = renderList(status);

  await user.keyboard(`{${TOGGLE}>}`);
  await user.click(rowIn('Unstaged files', 'index.html'));
  await user.click(rowIn('Unstaged files', 'style.css'));
  await user.keyboard(`{/${TOGGLE}}`);
  await waitFor(() => expect(pickedKeys('Unstaged files')).toEqual(['index.html', 'style.css']));

  await user.pointer({ keys: '[MouseRight]', target: rowIn('Unstaged files', 'index.html') });
  await waitFor(() => expect(menuLabels()).toEqual(['Stage 2 files', 'Discard 2 files']));

  await user.click(screen.getByRole('menuitem', { name: 'Discard 2 files' }));
  expect(actions).toEqual([{ kind: 'discard', selection: { paths: ['index.html', 'style.css'] } }]);
  expect(pickedKeys('Unstaged files')).toEqual(['index.html', 'style.css']);

  rerenderStatus({
    ...status,
    unstaged: status.unstaged.filter((file) => file.path === 'notes.md'),
  });
  await waitFor(() => expect(pickedKeys('Unstaged files')).toEqual([]));

  rerenderStatus(status);
  await waitFor(() => expect(pickedKeys('Unstaged files')).toEqual([]));

  await user.keyboard(`{${TOGGLE}>}`);
  await user.click(rowIn('Unstaged files', 'index.html'));
  await user.click(rowIn('Unstaged files', 'style.css'));
  await user.keyboard(`{/${TOGGLE}}`);
  await waitFor(() => expect(pickedKeys('Unstaged files')).toEqual(['index.html', 'style.css']));

  await user.pointer({ keys: '[MouseRight]', target: rowIn('Unstaged files', 'notes.md') });
  await waitFor(() =>
    expect(menuLabels()).toEqual(['View file', 'Copy path', 'Stage', 'Discard changes']),
  );
  expect(pickedKeys('Unstaged files')).toEqual([]);
});

test('selection clears across sections and drops paths that disappear from status', async () => {
  const status = threeUnstaged();
  const { user, rerenderStatus } = renderList(status, () => undefined);

  await user.keyboard(`{${TOGGLE}>}`);
  await user.click(rowIn('Unstaged files', 'index.html'));
  await user.click(rowIn('Unstaged files', 'notes.md'));
  await user.keyboard(`{/${TOGGLE}}`);
  await waitFor(() => expect(pickedKeys('Unstaged files')).toEqual(['index.html', 'notes.md']));

  rerenderStatus({
    ...status,
    unstaged: status.unstaged.filter((file) => file.path !== 'notes.md'),
  });
  await waitFor(() => expect(pickedKeys('Unstaged files')).toEqual(['index.html']));
  expect(screen.queryByRole('group', { name: 'Selected files' })).toBeNull();

  rerenderStatus(status);
  await waitFor(() => expect(pickedKeys('Unstaged files')).toEqual(['index.html']));

  rerenderStatus({ ...status, staged: [], unstaged: [] });
  rerenderStatus(status);
  await waitFor(() => expect(pickedKeys('Unstaged files')).toEqual([]));

  await user.keyboard(`{${TOGGLE}>}`);
  await user.click(rowIn('Unstaged files', 'index.html'));
  await user.keyboard(`{/${TOGGLE}}`);
  await waitFor(() => expect(pickedKeys('Unstaged files')).toEqual(['index.html']));

  await user.keyboard(`{${TOGGLE}>}`);
  await user.click(rowIn('Staged files', 'src/a.ts'));
  await user.keyboard(`{/${TOGGLE}}`);
  await waitFor(() => expect(pickedKeys('Staged files')).toEqual(['src/a.ts']));
  expect(pickedKeys('Unstaged files')).toEqual([]);
});

test('ScopeChanges keeps comparison list non-selectable and changeMenu preserves directory labels', () => {
  changesLayout.setState({ layout: 'list' });
  renderComponent(
    <ScopeChanges
      compared="Against main"
      files={[
        { path: 'index.html', change: 'modified', added: 1 },
        { path: 'style.css', change: 'modified', added: 2 },
      ]}
      onOpen={() => {}}
    />,
  );

  expect(
    screen.getByRole('grid', { name: 'Against main' }).getAttribute('aria-multiselectable'),
  ).toBeNull();

  const labels = (sections: ReturnType<typeof changeMenu>) =>
    sections.flatMap((section) => section.flatMap((item) => (item ? [item.label] : [])));

  expect(
    labels(
      changeMenu(
        { side: 'unstaged', paths: ['a.ts', 'b.ts'] },
        () => {},
        () => {},
      ),
    ),
  ).toEqual(['Stage', 'Discard changes']);

  expect(
    labels(bulkChangeMenu({ staged: ['s.ts'], unstaged: ['a.ts', 'b.ts'] }, () => {})),
  ).toEqual(['Stage 2 files', 'Unstage 1 file', 'Discard 2 files']);
});
