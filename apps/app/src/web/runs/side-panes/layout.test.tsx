/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';
import { useState } from 'react';

import { useRunSpace } from './layout';

// A run whose workspace can go, as it does when the run falls back to its skeleton or an error.
const Run = () => {
  const [shown, setShown] = useState(true);
  const { observe, workspace } = useRunSpace();

  return (
    <>
      <button type="button" onClick={() => setShown(!shown)}>
        Toggle
      </button>
      <output>{workspace ? 'held' : 'none'}</output>
      {shown && <div ref={observe} />}
    </>
  );
};

test("the run lets go of its workspace when it's gone, and takes the new one when it's back", async () => {
  const { user } = await renderComponent(<Run />);

  expect(screen.getByRole('status').textContent).toBe('held');

  await user.click(screen.getByRole('button', { name: 'Toggle' }));

  expect(screen.getByRole('status').textContent).toBe('none');

  await user.click(screen.getByRole('button', { name: 'Toggle' }));

  expect(screen.getByRole('status').textContent).toBe('held');
});
