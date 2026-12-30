/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, render, screen } from '@testing-library/react';
import { Component, Suspense } from 'react';
import type { ReactNode } from 'react';

import { preloadable } from './preloadable';

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError = () => ({ failed: true });

  override render() {
    return this.state.failed ? <p>Failed</p> : this.props.children;
  }
}

it('retries an import that failed while preloading, and shows the error once one fails on screen', async () => {
  let loads = 0;

  const Page = preloadable<object>(() => {
    loads++;

    return Promise.reject(new Error('offline'));
  });

  await expect(Page.preload()).rejects.toThrow('offline');
  await act(async () =>
    render(
      <Boundary>
        <Suspense>
          <Page />
        </Suspense>
      </Boundary>,
    ),
  );
  expect(await screen.findByText('Failed')).toBeTruthy();
  expect(loads).toBe(2);
});
