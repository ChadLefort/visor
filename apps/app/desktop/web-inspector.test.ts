import { expect, test } from 'bun:test';

import { detachWebInspector } from './web-inspector';

test.if(process.platform === 'darwin')(
  "macOS takes the setting through the app's own defaults",
  () => {
    expect(detachWebInspector('darwin')).toBe(true);
  },
);

test('Linux never loads the runtime, and a runtime that fails is no error', () => {
  let loaded = false;

  const runtime = () => {
    loaded = true;
    throw new Error('no libobjc');
  };

  expect(detachWebInspector('linux', runtime)).toBe(false);
  expect(loaded).toBe(false);
  expect(detachWebInspector('darwin', runtime)).toBe(false);
  expect(loaded).toBe(true);
});
