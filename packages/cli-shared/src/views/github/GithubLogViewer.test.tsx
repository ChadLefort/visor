import { afterEach, expect, mock, test } from 'bun:test';

import { testRender } from '@opentui/react/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';

import { GithubLogViewer } from './GithubLogViewer';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) act(cleanup);
});

test.each(['h', 'q'])('%s leaves the log once, so the view behind it stays', async (key) => {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, gcTime: Infinity } },
  });

  client.setQueryData(['github-job-log', 'acme/app', 7], { ok: true, data: 'build passed' });

  const onBack = mock(() => {});
  let setup!: Awaited<ReturnType<typeof testRender>>;

  await act(async () => {
    setup = await testRender(
      <QueryClientProvider client={client}>
        <GithubLogViewer repo="acme/app" jobId={7} jobName="build" onBack={onBack} />
      </QueryClientProvider>,
      { width: 80, height: 20 },
    );
  });
  cleanups.push(() => setup.renderer.destroy());

  await setup.renderOnce();
  expect(setup.captureCharFrame()).toContain('build passed');

  act(() => setup.mockInput.pressKey(key));

  expect(onBack).toHaveBeenCalledTimes(1);
});
