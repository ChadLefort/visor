/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { render, waitFor } from '@testing-library/react';

import { LiveReplyMessage } from './LiveReplyMessage';

const REPLY = 'The cake is a lie, and the companion cube knows it. ';
const LIVE = { key: 'reply-1', fresh: true };
const shown = () => document.querySelector('.message-partial .markdown-body')?.textContent ?? '';

// Every length the reply showed until the stored message took over, read as the page changed.
const watchLengths = () => {
  const lengths: number[] = [];

  new MutationObserver(() => {
    if (document.querySelector('.message-partial')) lengths.push(shown().length);
  }).observe(document.body, { childList: true, characterData: true, subtree: true });

  return lengths;
};

const stored = <p className="stored">{REPLY}</p>;

for (const cursor of [true, false])
  test(`a reply types out and gives way to the stored message, ${cursor ? 'with' : 'without'} the cursor`, async () => {
    const lengths = watchLengths();
    const { rerender } = render(<LiveReplyMessage text={REPLY} live={LIVE} cursor={cursor} />);

    await waitFor(() => expect(shown()).toBe(REPLY.trim()), { timeout: 5000 });
    // Letters a few at a time, never backwards, rather than all at once.
    expect(new Set(lengths).size).toBeGreaterThan(10);
    expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
    expect(document.querySelectorAll('.stream-cursor')).toHaveLength(cursor ? 1 : 0);

    rerender(
      <LiveReplyMessage text={REPLY} live={LIVE} cursor={cursor}>
        {stored}
      </LiveReplyMessage>,
    );

    // With the cursor, it blinks and goes before the stored message takes over; without, at once.
    if (cursor) {
      await waitFor(() =>
        expect(document.querySelector('[data-cursor-end] .stream-cursor')).not.toBeNull(),
      );
      expect(document.querySelector('.stored')).toBeNull();
    }

    await waitFor(() => expect(document.querySelector('.stored')).not.toBeNull(), {
      timeout: 5000,
    });
    expect(document.querySelector('.message-partial')).toBeNull();
  });
