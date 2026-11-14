/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { waitFor } from '@testing-library/react';
import type { InstructionsFile } from '@visor/shared/instructions';

import { settingsFixture } from './fixtures.test-utils';
import { renderSettings } from './settings-page.fixture';

const APPEND: InstructionsFile = {
  name: 'APPEND_SYSTEM.md',
  path: '/profile/APPEND_SYSTEM.md',
  state: 'missing',
  writable: true,
  text: '',
};

it('a file Visor cannot write says so, and its edits cannot be saved', async () => {
  const files: InstructionsFile[] = [
    { name: 'AGENTS.md', path: '/profile/AGENTS.md', state: 'missing', writable: false, text: '' },
    APPEND,
  ];

  const { element } = await renderSettings('/settings/instructions', (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings')
      return Response.json({ ...settingsFixture, restartRequired: false });

    if (pathname === '/api/instructions') return Response.json(files);

    return pathname.startsWith('/api/')
      ? Response.json({ error: 'Not here' }, { status: 404 })
      : undefined;
  });

  await waitFor(() => element('.notice-error'));
  expect(element('.notice-error').textContent).toBe(
    "Visor can't write /profile/AGENTS.md, so changes can't be saved.",
  );
  expect(
    [...document.querySelectorAll('.settings-section-description')].map((p) => p.textContent),
  ).toContain(
    'Goes first in every conversation. More specific instructions win./profile/AGENTS.mdNo file yet; saving creates it.',
  );
  expect(
    [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent === 'Save AGENTS.md',
    )?.disabled,
  ).toBe(true);
});
