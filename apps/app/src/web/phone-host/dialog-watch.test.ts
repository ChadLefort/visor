/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { waitFor } from '@testing-library/react';

import { recordingPhone } from './phone-host.fixture';

test('tells the app when a dialog opens over the page and when it goes', async () => {
  const { told, host } = recordingPhone(document);
  const dialogs = () => told.filter((message) => (message as { type: string }).type === 'dialog');

  host.serve({});

  const dialog = document.createElement('div');

  dialog.setAttribute('role', 'dialog');
  document.body.append(dialog);
  await waitFor(() => expect(dialogs()).toHaveLength(2));
  dialog.remove();
  await waitFor(() => expect(dialogs()).toHaveLength(3));
  host.stop();

  expect(dialogs()).toEqual([
    { type: 'dialog', open: false },
    { type: 'dialog', open: true },
    { type: 'dialog', open: false },
  ]);
});
