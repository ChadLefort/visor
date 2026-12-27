import { expect, test } from 'bun:test';

import { createWindowControls } from './controls-host';
import { windowControlsDelivery } from './controls-page';

const TOKEN = 'token';

const setup = () => {
  const listeners = new Map<string, () => void>();
  const calls: string[] = [];
  const shown: string[] = [];
  const drags: string[] = [];
  const state = { maximized: false, fullScreen: false };

  const receive = createWindowControls({
    token: TOKEN,
    execute: (script) => shown.push(script),
    drag: (drag) => drags.push(drag),
    window: {
      minimize: () => calls.push('minimize'),
      maximize: () => {
        state.maximized = true;
      },
      unmaximize: () => {
        state.maximized = false;
      },
      isMaximized: () => state.maximized,
      setFullScreen: (enabled) => {
        state.fullScreen = enabled;
      },
      isFullScreen: () => state.fullScreen,
      requestClose: () => calls.push('close'),
      on: (event, listener) => listeners.set(event, listener),
    },
  });

  return {
    calls,
    shown,
    drags,
    state,
    press: (control: string, token = TOKEN) => receive({ token, control }),
    receive,
    happen: (event: string) => listeners.get(event)?.(),
  };
};

test('the buttons minimize, maximize, restore and close the window', () => {
  const f = setup();

  f.press('minimize');
  f.press('close');
  expect(f.calls).toEqual(['minimize', 'close']);

  f.press('maximize');
  expect(f.state.maximized).toBe(true);
  f.press('maximize');
  expect(f.state.maximized).toBe(false);
});

test('the maximize button leaves full screen before anything else', () => {
  const f = setup();

  f.press('maximize');
  f.press('fullscreen');
  expect(f.state).toEqual({ maximized: true, fullScreen: true });

  f.press('maximize');
  expect(f.state).toEqual({ maximized: true, fullScreen: false });

  f.press('fullscreen');
  f.press('fullscreen');
  expect(f.state.fullScreen).toBe(false);
});

test('a page hears how the window is when it loads and whenever that changes', () => {
  const f = setup();

  f.press('ready');
  f.press('maximize');
  f.happen('resize');
  f.happen('blur');
  f.happen('focus');

  expect(f.shown).toEqual(
    [
      { maximized: false, fills: false, active: true },
      { maximized: true, fills: true, active: true },
      { maximized: true, fills: true, active: false },
      { maximized: true, fills: true, active: true },
    ].map(windowControlsDelivery),
  );
});

test('only messages from the buttons are taken', () => {
  const f = setup();

  expect(f.press('minimize', 'guess')).toBe(false);
  expect(f.press('reboot')).toBe(false);
  expect(f.calls).toEqual([]);
  expect(f.press('minimize')).toBe(true);
});

test('a drag that starts in the page reaches the window, and nothing else passes for one', () => {
  const f = setup();

  expect(f.receive({ token: TOKEN, drag: 'move' })).toBe(true);
  expect(f.receive({ token: TOKEN, drag: 'se' })).toBe(true);
  expect(f.receive({ token: 'guess', drag: 'move' })).toBe(false);
  expect(f.receive({ token: TOKEN, drag: 'up' })).toBe(false);
  expect(f.drags).toEqual(['move', 'se']);
});
