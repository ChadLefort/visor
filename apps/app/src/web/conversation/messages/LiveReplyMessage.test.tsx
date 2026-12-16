/** @vitest-environment happy-dom */
import { afterEach, expect, spyOn, test, vi } from 'bun:test';

import { act, render } from '@testing-library/react';
import { restoreAfterTest } from '@visor/testing/render.fixture';
import { Profiler } from 'react';

import { clearLivePartial, partialChannelKey, publishLivePartial } from '~/web/data/live-partial';

import { LiveReplyMessage } from './LiveReplyMessage';

const REPLY = 'The cake is a lie, and the companion cube knows it. ';
const LIVE = { key: 'reply-1', fresh: true };
const shown = () => document.querySelector('.message-partial .markdown-body')?.textContent ?? '';
const observers: MutationObserver[] = [];

afterEach(() => {
  for (const observer of observers.splice(0)) observer.disconnect();
});

const watchLengths = () => {
  const lengths: number[] = [];

  const observer = new MutationObserver(() => {
    if (document.querySelector('.message-partial')) lengths.push(shown().length);
  });

  observer.observe(document.body, { childList: true, characterData: true, subtree: true });
  observers.push(observer);

  return lengths;
};

// oxlint-disable-next-line visor/comments
// happy-dom runs frames as fast as it can at real time, so typing would take as long as it does
// on screen. These frames come only when a test plays them, 60 to each second of their own time.
const playFrames = () => {
  const waiting = new Map<number, FrameRequestCallback>();
  let last = 0;
  let now = 0;

  const requests = spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
    waiting.set(++last, callback);

    return last;
  });

  const cancels = spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((frame) => {
    waiting.delete(frame);
  });

  restoreAfterTest(() => {
    requests.mockRestore();
    cancels.mockRestore();
  });

  return async (until: () => boolean) => {
    for (let frame = 0; !until(); frame++) {
      if (frame === 600) throw new Error('Ten seconds of frames went by without it.');

      await act(async () => {
        now += 1000 / 60;

        const due = [...waiting.values()];

        waiting.clear();

        for (const callback of due) callback(now);
      });
    }
  };
};

const stored = <p className="stored">{REPLY}</p>;

test('a reply types out and gives way to the stored message', async () => {
  const play = playFrames();
  const lengths = watchLengths();
  const { rerender } = render(<LiveReplyMessage text={REPLY} live={LIVE} />);

  await play(() => shown() === REPLY.trim());
  expect(new Set(lengths).size).toBeGreaterThan(10);
  expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
  expect(document.querySelectorAll('.stream-cursor')).toHaveLength(1);

  vi.useFakeTimers();
  restoreAfterTest(() => vi.useRealTimers());
  rerender(
    <LiveReplyMessage text={REPLY} live={LIVE}>
      {stored}
    </LiveReplyMessage>,
  );
  await play(() => document.querySelector('[data-cursor-end] .stream-cursor') !== null);
  expect(document.querySelector('.stored')).toBeNull();

  act(() => {
    vi.runOnlyPendingTimers();
  });
  expect(document.querySelector('.stored')).not.toBeNull();
  expect(document.querySelector('.message-partial')).toBeNull();
});

test('a line types a letter at a time without drawing the reply again for each', async () => {
  const play = playFrames();
  const lengths = watchLengths();
  let commits = 0;

  render(
    <Profiler id="reply" onRender={() => commits++}>
      <LiveReplyMessage text={REPLY} live={LIVE} />
    </Profiler>,
  );

  await play(() => shown() === REPLY.trim());
  expect(new Set(lengths).size).toBeGreaterThan(10);
  expect(commits).toBeLessThan(5);
  expect(document.querySelector('.stream-cursor')?.previousSibling?.textContent).toBe(REPLY.trim());
});

test('a reply of several blocks types each in its own block, in order', async () => {
  const blocks = '## Chamber 19\n\nThe cake is a lie.\n\n- Find the cube\n- Keep it';
  const play = playFrames();
  const lengths = watchLengths();

  render(<LiveReplyMessage text={blocks} live={LIVE} />);

  await play(() => shown() === 'Chamber 19The cake is a lie.Find the cubeKeep it');
  expect(document.querySelectorAll('.message-partial li')).toHaveLength(2);
  expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
  expect(document.querySelector('.message-partial h2')?.textContent).toBe('Chamber 19');
});

test('a reply that grows through the live channel never types back over itself', async () => {
  const reply =
    'The cake is a lie! The companion cube knows it.\n\nFind the cube:\n\n- Keep it\n- Never let go';

  const streamKey = ['snapshot', 'TEST-431'];
  const channel = partialChannelKey(streamKey);
  const play = playFrames();
  const lengths = watchLengths();

  restoreAfterTest(() => clearLivePartial(channel));
  render(<LiveReplyMessage text={reply.slice(0, 9)} live={LIVE} streamKey={streamKey} />);

  for (let end = 24; end < reply.length + 24; end += 24) {
    act(() => publishLivePartial(channel, reply.slice(0, end)));

    let frames = 0;

    await play(() => frames++ === 9);
  }

  await play(() => shown().endsWith('Never let go'));
  expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
  expect(document.querySelectorAll('.message-partial li')).toHaveLength(2);
});
