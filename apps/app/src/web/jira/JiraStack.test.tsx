/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { JiraIssue } from '@visor/shared/jira/jira-panel';
import { useState } from 'react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { JiraStack } from './JiraStack';

const issues: JiraIssue[] = [
  {
    key: 'PROJ-1',
    summary: 'Fix the menu',
    status: 'In Progress',
    type: 'Task',
    priority: 'Medium',
    updated: '2026-01-01T00:00:00Z',
  },
];

const Lane = () => {
  const [busy, setBusy] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setBusy(true)}>
        Start a move
      </button>
      <JiraStack
        column={{
          title: 'In Progress',
          lanes: [{ id: '2', name: 'In Progress', column: 'In Progress' }],
        }}
        issues={issues}
        linked={() => busy}
        pending={busy}
        onMove={() => {}}
        onDrag={() => {}}
      />
    </>
  );
};

it('cards redraw when a move starts or a chat links, though the issues stay the same', async () => {
  const { user } = await renderWebComponent(<Lane />);
  const move = () => screen.getByRole('button', { name: 'Move PROJ-1' });

  await waitFor(() => expect(move().hasAttribute('disabled')).toBe(false));
  expect(screen.queryByLabelText('Linked to a chat')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Start a move' }));

  await waitFor(() => expect(move().hasAttribute('disabled')).toBe(true));
  expect(screen.getByLabelText('Linked to a chat')).toBeTruthy();
});
