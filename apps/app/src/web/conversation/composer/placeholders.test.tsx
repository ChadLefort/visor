/** @vitest-environment happy-dom */
import { afterEach, expect, setSystemTime, spyOn, test } from 'bun:test';

import { render } from '@testing-library/react';
import { GREETINGS } from '@visor/shared/greeting';
import type { FC } from 'react';

import { useNewChatPlaceholder, useReplyPlaceholder } from './placeholders';

afterEach(() => {
  setSystemTime();
});

const Probe: FC<{ read: () => string }> = ({ read }) => <output>{read()}</output>;

const samplePool = (read: () => string, sentinel: boolean) => {
  const values = new Set<string>();
  const gate = sentinel ? GREETINGS.thresholds.sentinel : 0;

  for (let index = 0; index < 40; index += 1) {
    const pick = index / 40;
    let calls = 0;

    const random = spyOn(Math, 'random').mockImplementation(() => {
      calls += 1;

      return calls === 1 ? gate : pick;
    });

    try {
      const view = render(<Probe read={read} />);

      values.add(view.container.textContent ?? '');
      view.unmount();
    } finally {
      random.mockRestore();
    }
  }

  return values;
};

const difference = (source: ReadonlySet<string>, base: ReadonlySet<string>) =>
  new Set([...source].filter((item) => !base.has(item)));

test('picks disjoint everyday and Sentinel pools, fills project names, and stays stable across renders', () => {
  setSystemTime(new Date(2026, 10, 11, 14, 0));

  for (const read of [
    () => useNewChatPlaceholder(),
    () => useNewChatPlaceholder('Visor'),
    () => useReplyPlaceholder(),
  ]) {
    const everyday = samplePool(read, false);
    const sentinel = samplePool(read, true);

    expect(everyday.size).toBeGreaterThan(0);
    expect(sentinel.size).toBeGreaterThan(0);

    for (const line of sentinel) expect(everyday.has(line)).toBe(false);
  }

  for (const sentinel of [false, true]) {
    for (const line of samplePool(() => useNewChatPlaceholder('Visor'), sentinel)) {
      expect(line).toContain('Visor');
      expect(line).not.toContain('{project}');
    }
  }

  const random = spyOn(Math, 'random').mockReturnValue(0);

  try {
    const view = render(<Probe read={() => useNewChatPlaceholder()} />);
    const first = view.container.textContent;

    random.mockReturnValue(0.9);
    view.rerender(<Probe read={() => useNewChatPlaceholder()} />);
    expect(view.container.textContent).toBe(first);
    view.unmount();
  } finally {
    random.mockRestore();
  }
});

test('adds morning and late-night prompts according to the local hour', () => {
  setSystemTime(new Date(2026, 10, 11, 14, 0));

  const afternoon = samplePool(() => useNewChatPlaceholder(), false);

  setSystemTime(new Date(2026, 10, 11, 8, 0));

  const morning = samplePool(() => useNewChatPlaceholder(), false);

  setSystemTime(new Date(2026, 10, 11, 23, 0));

  const lateNight = samplePool(() => useNewChatPlaceholder(), false);

  setSystemTime(new Date(2026, 10, 11, 2, 0));

  const preDawn = samplePool(() => useNewChatPlaceholder(), false);

  const morningExtras = difference(morning, afternoon);
  const nightExtras = difference(lateNight, afternoon);

  expect(morningExtras.size).toBeGreaterThan(0);
  expect(nightExtras.size).toBeGreaterThan(0);
  expect(preDawn).toEqual(lateNight);

  for (const line of afternoon) {
    expect(morning.has(line)).toBe(true);
    expect(lateNight.has(line)).toBe(true);
  }

  for (const line of morningExtras) expect(nightExtras.has(line)).toBe(false);
});
