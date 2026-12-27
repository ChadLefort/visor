/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { PairingSide } from '@visor/shared/link/link';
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

test.each([
  ['linked', 'Done'],
  ['waiting', 'Cancel'],
] as const)(
  'closing a %s request on the Visor that was asked forgets it, so it shows once',
  async (state, button) => {
    const { user, sent } = open({ ...lab, state }, false, () => Response.json({ incoming: [] }));

    await user.click(screen.getByRole('button', { name: button }));
    await waitFor(() =>
      expect(sent).toEqual([{ path: '/api/link/pairing/cancel', body: { id: lab.id } }]),
    );
  },
);

test('the Visor that asked shows the same code and confirms it matches by its id', async () => {
  const { user, sent } = open({ ...lab, name: 'Studio', code: '042137' }, true, () =>
    Response.json({ incoming: [] }),
  );

  expect(screen.getByLabelText('Code 0 4 2 1 3 7').textContent).toBe('042 137');
  expect(
    screen.getByText(
      'Check that Studio shows this code, then press Codes match here and Approve there:',
    ),
  ).toBeDefined();
  expect(screen.queryByRole('textbox')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Codes match' }));
  await waitFor(() =>
    expect(sent).toEqual([{ path: '/api/link/pairing/match', body: { id: lab.id } }]),
  );
});

test('both sides read who joins whom before they confirm', () => {
  const joining: PairingSide = { ...lab, code: '042137', toJoin: true };

  const { unmount } = open(joining, true, () => Response.json({ incoming: [] }));

  expect(screen.getByRole('heading', { name: 'Join Lab Mac?' })).toBeDefined();
  expect(screen.getByText(/This instance joins the group Lab Mac is in\./)).toBeDefined();
  unmount();

  open(joining, false, () => Response.json({ incoming: [] }));
  expect(screen.getByRole('heading', { name: 'Lab Mac wants to join' })).toBeDefined();
  expect(screen.getByText(/Lab Mac joins this instance's group\./)).toBeDefined();
});

test('cancelling on the Visor that asked ends it by its id', async () => {
  const { user, sent } = open({ ...lab, name: 'Studio', code: '042137' }, true, () =>
    Response.json({ incoming: [] }),
  );

  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() =>
    expect(sent).toEqual([{ path: '/api/link/pairing/cancel', body: { id: lab.id } }]),
  );
});
