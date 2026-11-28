/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { fireEvent, screen } from '@testing-library/react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { MessageItem } from './MessageItem';
import { ThinkingTrace } from './ThinkingTrace';

const LONG = Array.from({ length: 8 }, (_, line) => `Step ${line + 1}: check one more file.`).join(
  '\n',
);

it('shows thinking as a labelled trace apart from the reply, whole when short', async () => {
  await renderWebComponent(
    <MessageItem
      message={{ id: 'a:0', role: 'assistant', text: '', thinking: 'Read it first.' }}
    />,
  );

  const trace = screen.getByRole('group', { name: 'Thinking' });

  expect(trace.textContent).toBe('Read it first.');
  expect(trace.closest('.message')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});

it('folds a long trace until the reader opens it, and shows a streaming one unfolded', async () => {
  const view = await renderWebComponent(<ThinkingTrace text={LONG} />);
  const text = () => screen.getByRole('group', { name: 'Thinking' }).querySelector('p');
  const more = screen.getByRole('button', { name: 'Show all thinking' });

  expect(text()?.hasAttribute('data-folded')).toBe(true);
  expect(more.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(more);
  expect(text()?.hasAttribute('data-folded')).toBe(false);
  expect(screen.getByRole('button', { name: 'Show less' }).getAttribute('aria-expanded')).toBe(
    'true',
  );

  view.rerender(<ThinkingTrace text={LONG} streaming />);
  expect(screen.queryByRole('button')).toBeNull();
  expect(text()?.hasAttribute('data-streaming')).toBe(true);
});
