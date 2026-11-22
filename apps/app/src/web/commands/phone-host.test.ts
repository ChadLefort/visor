import { describe, expect, test } from 'bun:test';

import { createPhoneHost, PhoneHostSearchSchema } from './phone-host';
import { recordingPhone } from './phone-host.fixture';

const methods = {
  message: () => 'written',
  sent: () => {},
  dismiss: () => {},
  seed: () => {},
  refresh: () => {},
  reveal: () => {},
  openTab: () => {},
  closeTab: () => {},
  closeOtherTabs: () => {},
};

describe('the iPhone editor host', () => {
  test("inside the app's web view, lets the app run commands and ask for its own", () => {
    const { told, win, host } = recordingPhone();

    expect(host.serve(methods)).toBe(true);
    expect(win.visorPhone?.run?.('no-such-command')).toBe(false);
    expect(() => win.visorPhone?.run?.(7)).toThrow();
    expect(win.visorPhone?.message?.({})).toBe('written');
    expect(told).toEqual([{ type: 'ready' }]);
  });

  test('tells the app each thing, and what shows only when it changes', () => {
    const { told, host } = recordingPhone();

    host.tell({ type: 'open', ids: ['a'] });
    host.tell({ type: 'open', ids: ['a'] });
    host.report({ type: 'selection', selected: true });
    host.report({ type: 'selection', selected: true });
    host.report({ type: 'tabs', folder: '/repo', tabs: [], active: undefined });
    host.report({ type: 'selection', selected: false });

    expect(told).toEqual([
      { type: 'open', ids: ['a'] },
      { type: 'open', ids: ['a'] },
      { type: 'selection', selected: true },
      { type: 'tabs', folder: '/repo', tabs: [] },
      { type: 'selection', selected: false },
    ]);
  });

  test('anywhere else, leaves the page alone', () => {
    const win = {};

    expect(createPhoneHost(win).serve(methods)).toBe(false);
    expect(win).toEqual({});
  });
});

test('the address asks for the phone host only with true', () => {
  expect(PhoneHostSearchSchema.parse({ phone: true })).toEqual({ phone: true });
  expect(PhoneHostSearchSchema.parse({ phone: 1 })).toEqual({});
  expect(PhoneHostSearchSchema.parse({ phone: 'yes' })).toEqual({});
});
