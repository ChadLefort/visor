/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { SplitLine } from '@visor/shared/workflow/orchestration';
import { testQueryClient } from '@visor/testing/render.fixture';
import { useState } from 'react';
import type { FC } from 'react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { InstancePicker } from './InstancePicker';
import { answerInstances } from './instances-data.fixture';

const Line: FC = () => {
  const [line, setLine] = useState<SplitLine>({
    id: 'fixtures',
    title: 'Port the fixtures',
    brief: 'Move them.',
  });

  return (
    <InstancePicker
      line={line}
      orchestrator={{ repository: '/projects/chambers' }}
      onChange={(change) => setLine({ ...line, ...change })}
    />
  );
};

it('offers this instance and each linked one, and only those that can take the work', async () => {
  const { aria, user } = await renderWebComponent(<Line />, { handleRequest: answerInstances });
  const trigger = await screen.findByRole('button', { name: /Instance/ });
  const picker = aria.createTester('Select', { root: trigger });

  await picker.open();
  await waitFor(() =>
    expect(picker.getOptions().map((option) => option.textContent)).toEqual([
      'This instance',
      'SStudioHas the repository',
      'TTowerWill clone it',
      "GGLaDOSDoesn't answer",
    ]),
  );
  expect(
    picker.getOptions().map((option) => option.getAttribute('aria-disabled') === 'true'),
  ).toEqual([false, false, false, true]);

  const tower = picker.getOptions()[2];

  if (!tower) throw new Error('Tower is missing.');

  await user.click(tower);
  expect(await screen.findByText('Tower uses its own workflow for this project.')).toBeTruthy();
  expect(trigger.textContent).toContain('Tower');
});

it("doesn't show while this instance isn't linked", async () => {
  const queryClient = testQueryClient();

  await renderWebComponent(<Line />, {
    queryClient,
    handleRequest: (request) =>
      new URL(request.url).pathname === '/api/link' ? Response.json({ linked: false }) : undefined,
  });

  // Once the link is read, there's nothing to pick from.
  await waitFor(() => expect(queryClient.getQueryState(['link'])?.status).toBe('success'));
  expect(screen.queryByRole('button', { name: /Instance/ })).toBeNull();
});

it("reads Can't tell for every instance when the project can't be asked about", async () => {
  const { aria } = await renderWebComponent(<Line />, {
    handleRequest: (request) =>
      new URL(request.url).pathname === '/api/link/repository'
        ? Response.json({ error: "That directory isn't one of your projects." }, { status: 400 })
        : answerInstances(request),
  });

  const picker = aria.createTester('Select', {
    root: await screen.findByRole('button', { name: /Instance/ }),
  });

  await picker.open();
  await waitFor(() =>
    expect(picker.getOptions().map((option) => option.textContent)).toEqual([
      'This instance',
      "SStudioCan't tell",
      "TTowerCan't tell",
      "GGLaDOSCan't tell",
    ]),
  );
});
