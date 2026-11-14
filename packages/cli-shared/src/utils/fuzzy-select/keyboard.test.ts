import { beforeEach, describe, expect, it, mock } from 'bun:test';

await mock.module('@visor/cli-shared/hooks/useViewKeyboard', () => ({
  useViewKeyboard: (handler: typeof keyboardHandler) => {
    keyboardHandler = handler;
  },
}));

let keyboardHandler:
  ((event: { eventType: string; name: string; ctrl: boolean; shift: boolean }) => void) | null =
  null;

const { useFuzzySelectKeyboard } = await import('@visor/cli-shared/utils/fuzzy-select/keyboard');

describe('useFuzzySelectKeyboard', () => {
  beforeEach(() => {
    keyboardHandler = null;
  });

  it('clears query on dd without rerender', () => {
    const lastKeyRef = { current: '' };
    const lastGPressRef = { current: 0 };
    const clearQuery = mock();

    useFuzzySelectKeyboard({
      mode: 'normal',
      setMode: mock(),
      focusNext: mock(),
      focusPrev: mock(),
      pageDown: mock(),
      pageUp: mock(),
      jumpToStart: mock(),
      jumpToEnd: mock(),
      selectCurrent: mock(),
      backOrClear: mock(),
      clearQuery,
      lastKeyRef,
      lastGPressRef,
    });

    expect(keyboardHandler).not.toBeNull();

    keyboardHandler?.({ eventType: 'press', name: 'd', ctrl: false, shift: false });
    expect(lastKeyRef.current).toBe('d');
    expect(clearQuery).not.toHaveBeenCalled();

    keyboardHandler?.({ eventType: 'press', name: 'd', ctrl: false, shift: false });
    expect(clearQuery).toHaveBeenCalledTimes(1);
    expect(lastKeyRef.current).toBe('');
    expect(lastGPressRef.current).toBe(0);
  });
});
