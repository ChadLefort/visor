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

test('the Visor that was asked takes the code its owner types, and never shows one', async () => {
  const { user, sent } = open(lab, false, () =>
    Response.json({ error: "That isn't the code it shows. Try again." }, { status: 400 }),
  );

  const link = screen.getByRole('button', { name: 'Link' });
  const code = screen.getByRole('textbox', { name: 'Code' });

  expect(screen.getByText(/Lab Mac at visor-lab\.local wants to link\./)).toBeDefined();
  expect(link.hasAttribute('disabled')).toBe(true);

  await user.type(code, '12 34x5');
  expect(link.hasAttribute('disabled')).toBe(true);

  await user.type(code, '6');
  await user.click(link);

  await waitFor(() =>
    expect(sent).toEqual([{ path: '/api/link/pairing/code', body: { code: '123456' } }]),
  );
  expect(await screen.findByText("That isn't the code it shows. Try again.")).toBeDefined();
});

test('the Visor that asked shows the code to type on the other, and links by its id', async () => {
  const { user, sent } = open({ ...lab, name: 'Studio', code: '042137' }, true, () =>
    Response.json({ incoming: [] }),
  );

  expect(screen.getByLabelText('Code 0 4 2 1 3 7').textContent).toBe('042 137');
  expect(screen.queryByRole('textbox')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Link' }));
  await waitFor(() =>
    expect(sent).toEqual([{ path: '/api/link/pairing/confirm', body: { id: lab.id } }]),
  );
});
