/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { fireEvent, waitFor } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';
import { useState } from 'react';

import { ConfirmDialog } from './ConfirmDialog';

const Deleting = () => {
  const [open, setOpen] = useState(true);
  const [error, setError] = useState<Error>();

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <ConfirmDialog
        isOpen={open}
        onOpenChange={setOpen}
        title="Delete this event?"
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        action={{ isPending: false, error, reset: () => setError(undefined) }}
        onConfirm={() => setError(new Error("Couldn't delete it."))}
      >
        <p>It goes for good.</p>
      </ConfirmDialog>
    </>
  );
};

it('forgets the last failure once it closes', async () => {
  const { getByRole, getByText, queryByRole, queryByText } = renderComponent(<Deleting />);

  fireEvent.click(getByRole('button', { name: 'Delete' }));
  expect(getByText("Couldn't delete it.")).toBeTruthy();

  fireEvent.click(getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(queryByRole('alertdialog')).toBeNull());

  fireEvent.click(getByText('Open'));
  expect(getByRole('alertdialog')).toBeTruthy();
  expect(queryByText("Couldn't delete it.")).toBeNull();
});
