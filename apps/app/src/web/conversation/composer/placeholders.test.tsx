/** @vitest-environment happy-dom */
import { expect, spyOn, test } from 'bun:test';

import { render } from '@testing-library/react';
import { type FC } from 'react';

import { useNewChatPlaceholder, useReplyPlaceholder } from './placeholders';

const Probe: FC<{ read: () => string }> = ({ read }) => <output>{read()}</output>;

const readWithRandom = (roll: number, read: () => string) => {
  const random = spyOn(Math, 'random').mockReturnValue(roll);

  try {
    const view = render(<Probe read={read} />);
    const value = view.container.textContent ?? '';

    view.unmount();

    return value;
  } finally {
    random.mockRestore();
  }
};

test('rolls near 0 pick everyday placeholders while rolls at or above 0.75 pick Sentinel lines', () => {
  expect(readWithRandom(0, () => useNewChatPlaceholder())).toBe('What are you working on today?');
  expect(readWithRandom(0.8, () => useNewChatPlaceholder())).toBe('Ready for testing...');

  expect(readWithRandom(0, () => useNewChatPlaceholder('Visor'))).toBe(
    'What should change in Visor?',
  );
  expect(readWithRandom(0.8, () => useNewChatPlaceholder('Visor'))).toBe(
    'Let’s see what Visor did now.',
  );

  expect(readWithRandom(0, () => useReplyPlaceholder())).toBe('Reply to Visor...');
  expect(readWithRandom(0.8, () => useReplyPlaceholder())).toBe('Ready for the next step...');
});
