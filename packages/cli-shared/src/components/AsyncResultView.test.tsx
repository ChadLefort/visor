import { afterEach, expect, test } from 'bun:test';

import { testRender } from '@opentui/react/test-utils';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { eventually } from '@visor/testing/eventually.fixture';
import { act } from 'react';

import { resultQuery } from '../query-client';
import type { Result } from '../types/result';
import { AsyncResultView } from './AsyncResultView';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) act(cleanup);
});

const View = ({ read }: { read: () => Promise<Result<string>> }) => (
  <AsyncResultView
    query={useQuery(resultQuery(['fixture'], read))}
    loadingLabel="Loading fixture..."
    errorHint="Check the fixture"
    onBack={() => {}}
    renderData={(data) => <text>Data: {data}</text>}
  />
);

// Renders the view with a read the test answers when it chooses.
const render = async () => {
  let answer: (result: Result<string>) => void = () => {};
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const setup = await testRender(
    <QueryClientProvider client={client}>
      <View read={() => new Promise((resolve) => (answer = resolve))} />
    </QueryClientProvider>,
    { width: 60, height: 20 },
  );

  cleanups.push(() => setup.renderer.destroy());

  const frame = async () => {
    await setup.renderOnce();

    return setup.captureCharFrame();
  };

  // Renders until the loader gives way to what the read answered.
  const settle = async (result: Result<string>) => {
    await act(async () => answer(result));

    return eventually(
      async () => {
        await act(() => setup.renderOnce());

        const shown = setup.captureCharFrame();

        return shown.includes('Loading fixture...') ? undefined : shown;
      },
      { message: 'The loader never went away.' },
    );
  };

  return { frame, settle };
};

test('shows the loader until the read answers, then its data', async () => {
  const view = await render();

  expect(await view.frame()).toContain('Loading fixture...');
  expect(await view.settle({ ok: true, data: 'fixture data' })).toContain('Data: fixture data');
});

test('a failed result shows its error and hint instead of data', async () => {
  const view = await render();
  const shown = await view.settle({ ok: false, error: 'gh is not signed in' });

  expect(shown).toContain('gh is not signed in');
  expect(shown).toContain('Check the fixture');
  expect(shown).not.toContain('Data:');
});
