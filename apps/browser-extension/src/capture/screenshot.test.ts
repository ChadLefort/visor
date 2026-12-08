import { expect, test } from 'bun:test';

import { chromeFixture } from '../testing/chrome.fixture';
import { createCapture } from './screenshot';

const take = (
  change: (capture: ReturnType<typeof createCapture>) => void,
  when: 'before' | 'during',
) => {
  const f = chromeFixture();
  const capture = createCapture(f.api);

  if (when === 'before') {
    f.state.onSnapshot = async (count) => {
      if (count === 1) change(capture);
    };
  } else {
    f.state.onScreenshot = () => change(capture);
  }

  return capture.capture(
    {
      tabId: 1,
      sourceOrigin: 'https://source.test',
      pairingId: f.pairingId,
      origin: 'http://localhost:3141',
      key: 'chat:1',
      title: 'Conversation',
    },
    { assertAuthority: () => {} },
  );
};

test('takes the view when its tab and window hold still, even as others change', async () => {
  const pick = await take((capture) => {
    capture.updated(3);
    capture.activated(20);
  }, 'during');

  expect(pick.kind).toBe('view');
});

test.each([
  ['tab update', 'before', 'changed before capture'],
  ['tab update', 'during', 'changed during capture'],
  ['window switch', 'before', 'changed before capture'],
  ['window switch', 'during', 'changed during capture'],
] as const)('refuses the view after a %s %s the screenshot', async (kind, when, message) => {
  await expect(
    take((capture) => (kind === 'tab update' ? capture.updated(1) : capture.activated(10)), when),
  ).rejects.toThrow(message);
});
