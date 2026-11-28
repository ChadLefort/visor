/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { PairingSide } from '@visor/shared/link';
import { renderComponent } from '@visor/testing/render.fixture';

import { PairingDialog } from './PairingDialog';

const lab: PairingSide = {
  id: 'a'.repeat(32),
  name: 'Lab Mac',
  url: 'https://visor-lab.local:3141',
  state: 'confirm',
};

const open = (side: PairingSide, asked: boolean, answer: (body: unknown) => Response) => {
  const sent: { path: string; body: unknown }[] = [];

  const page = renderComponent(<PairingDialog side={side} asked={asked} onClose={() => {}} />, {
    handleRequest: async (request) => {
      const body: unknown = await request.json();

      sent.push({ path: new URL(request.url).pathname, body });

      return answer(body);
    },
  });

  return { ...page, sent };
};

test('the Visor that was asked shows the code and approves by its id', async () => {
  const { user, sent } = open({ ...lab, code: '042137' }, false, () =>
    Response.json({ error: 'That link request has ended.' }, { status: 400 }),
  );

  expect(screen.getByText(/Lab Mac at visor-lab\.local wants to link\./)).toBeDefined();
  expect(screen.getByLabelText('Code 0 4 2 1 3 7').textContent).toBe('042 137');
  expect(screen.queryByRole('textbox')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Approve' }));
  await waitFor(() =>
    expect(sent).toEqual([{ path: '/api/link/pairing/approve', body: { id: lab.id } }]),
  );
  expect(await screen.findByText('That link request has ended.')).toBeDefined();
});

test('the Visor that was asked denies by its id', async () => {
  const { user, sent } = open({ ...lab, code: '042137' }, false, () =>
    Response.json({ incoming: [] }),
  );

  await user.click(screen.getByRole('button', { name: 'Deny' }));
  await waitFor(() =>
    expect(sent).toEqual([{ path: '/api/link/pairing/deny', body: { id: lab.id } }]),
  );
});

test('the Visor that asked shows the same code and only waits, with nothing to press but Cancel', async () => {
  const { user, sent } = open({ ...lab, name: 'Studio', code: '042137' }, true, () =>
    Response.json({ incoming: [] }),
  );

  expect(screen.getByLabelText('Code 0 4 2 1 3 7').textContent).toBe('042 137');
  expect(screen.getByText('Approve it on Studio if it shows the same code:')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Link' })).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() =>
    expect(sent).toEqual([{ path: '/api/link/pairing/cancel', body: { id: lab.id } }]),
  );
});
