/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { boardCards } from '@visor/shared/tasks/task-board';
import { useState } from 'react';

import { renderWebComponent } from '@/web/testing/render.fixture';

import { BoardLane } from './BoardLane';
import { dashboard, task } from './test-fixtures';

// One list, as the dashboard keeps it while a move runs.
const cards = boardCards(dashboard);

const Lane = () => {
  const [pending, setPending] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setPending(true)}>
        Start a move
      </button>
      <BoardLane
        column="Backlog"
        cards={cards}
        dashboard={dashboard}
        pending={pending}
        onMove={() => {}}
        onEdit={() => {}}
        onSelect={() => {}}
      />
    </>
  );
};

it('cards redraw when a move starts, though the cards stay the same', async () => {
  const { user } = await renderWebComponent(<Lane />);
  const move = () => screen.getByRole('button', { name: `Move ${task.title}` });

  await waitFor(() => expect(move().hasAttribute('disabled')).toBe(false));

  await user.click(screen.getByRole('button', { name: 'Start a move' }));

  await waitFor(() => expect(move().hasAttribute('disabled')).toBe(true));
});
