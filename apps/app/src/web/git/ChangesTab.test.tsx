/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';
import { Button } from '@visor/ui/controls';
import { COLLECTION } from '@visor/ui/vim/dom';

import { changesLayout } from './changes-layout';
import { ChangesBar } from './ChangesTab';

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

  // Pressing the active toggle keeps single selection instead of clearing both.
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
