import { describe, expect, test } from 'bun:test';

import { startPhoneHost } from './phone-host';

const root = () => {
  const attributes = new Map<string, string>();

  return {
    attributes,
    element: {
      setAttribute: (name: string, value: string) => attributes.set(name, value),
    } as unknown as HTMLElement,
  };
};

describe('the iPhone editor host', () => {
  test("inside the app's web view, marks the page and lets the app run commands", () => {
    const sent: unknown[] = [];

    const win: Parameters<typeof startPhoneHost>[0] = {
      webkit: {
        messageHandlers: { visorEditor: { postMessage: (message) => sent.push(message) } },
      },
    };

    const page = root();

    expect(startPhoneHost(win, page.element)).toBe(true);
    expect(page.attributes.has('data-phone-host')).toBe(true);
    expect(win.visorPhone?.run('no-such-command')).toBe(false);
    expect(sent).toEqual([{ type: 'ready' }]);
  });

  test('anywhere else, leaves the page alone', () => {
    const win: Parameters<typeof startPhoneHost>[0] = {};
    const page = root();

    expect(startPhoneHost(win, page.element)).toBe(false);
    expect(page.attributes.size).toBe(0);
    expect(win.visorPhone).toBeUndefined();
  });
});
