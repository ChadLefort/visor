import { describe, expect, test } from 'bun:test';

import { PhoneHostSearchSchema, startPhoneHost, tellPhone } from './phone-host';

describe('the iPhone editor host', () => {
  test("inside the app's web view, lets the app run commands and ask for its own", () => {
    const sent: unknown[] = [];

    const win: Parameters<typeof startPhoneHost>[0] = {
      webkit: {
        messageHandlers: { visorEditor: { postMessage: (message) => sent.push(message) } },
      },
    };

    expect(startPhoneHost(win, { echo: (input) => input })).toBe(true);
    expect(win.visorPhone?.run?.('no-such-command')).toBe(false);
    expect(() => win.visorPhone?.run?.(7)).toThrow();
    expect(win.visorPhone?.echo?.('hi')).toBe('hi');
    expect(sent).toEqual([{ type: 'ready' }]);
    tellPhone({ type: 'open', ids: ['a'] });
    expect(sent).toEqual([{ type: 'ready' }, { type: 'open', ids: ['a'] }]);
  });

  test('anywhere else, leaves the page alone', () => {
    const win: Parameters<typeof startPhoneHost>[0] = {};

    expect(startPhoneHost(win, {})).toBe(false);
    expect(win.visorPhone).toBeUndefined();
  });
});

test('the address asks for the phone host only with true', () => {
  expect(PhoneHostSearchSchema.parse({ phone: true })).toEqual({ phone: true });
  expect(PhoneHostSearchSchema.parse({ phone: 1 })).toEqual({});
  expect(PhoneHostSearchSchema.parse({ phone: 'yes' })).toEqual({});
});
