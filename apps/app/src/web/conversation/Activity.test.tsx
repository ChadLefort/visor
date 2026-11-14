/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';

import { DashboardSearchSchema } from '@/web/router/search';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { ActivityFixture, seedActivity } from './Activity.fixture';

const label = () => document.querySelector('.working-label');
const sidebar = () => document.querySelector<HTMLElement>('.sidebar');

const setup = async () => {
  // Nothing fetches: the conversation shows only what the fixture holds, as on its page.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false } },
  });

  seedActivity(queryClient);

  const view = await renderWebComponent(<ActivityFixture />, {
    queryClient,
    validateSearch: DashboardSearchSchema,
  });

  const select = (scenario: string) =>
    view.user.click(
      within(screen.getByRole('navigation', { name: 'Activity scenarios' })).getByRole('button', {
        name: scenario,
      }),
    );

  return { ...view, select };
};

it('shows live model status only while Visor works, and each settled state’s conversation icon', async () => {
  const { select } = await setup();
  const spinners = () => sidebar()?.querySelectorAll('.spin').length;

  await waitFor(() => expect(label()?.firstChild?.textContent).toBe('thinking'));
  expect(spinners()).toBe(2);

  for (const scenario of ['waiting-model', 'retry', 'partial', 'tool']) {
    await select(scenario);

    if (scenario === 'waiting-model') {
      await waitFor(() => expect(document.querySelector('.working-shimmer')).not.toBeNull());
      expect(label()?.firstChild?.textContent).toBe('waiting for the model');
    } else {
      await waitFor(() => expect(document.querySelector('.working-shimmer')).toBeNull());
    }

    if (scenario === 'retry') expect(label()?.textContent).toBe('retrying');

    if (scenario === 'partial' || scenario === 'tool') expect(label()).toBeNull();

    expect(spinners()).toBe(2);
  }

  for (const [scenario, status] of [
    ['waiting', 'Waiting for you'],
    ['approval', 'Needs approval'],
    ['blocked', 'Blocked'],
    ['stopped', 'Stopped'],
    ['completed', 'Completed'],
  ] as const) {
    await select(scenario);
    await waitFor(() => expect(sidebar()?.querySelector('.spin')).toBeNull());
    expect(label()).toBeNull();
    expect(sidebar()?.querySelector(`.ticket-status-icon [aria-label="${status}"]`)).not.toBeNull();
  }

  expect(document.querySelector('.chat-item [aria-label="Finished"]')).not.toBeNull();
});
