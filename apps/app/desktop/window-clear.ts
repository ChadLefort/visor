import { dlopen, FFIType } from 'bun:ffi';
import type { Pointer } from 'bun:ffi';

import { loadObjc, OBJC_LIBRARY } from './objc';

// What Electrobun's `transparent` window option does, done here instead: that option also turns
// every CEF browser pane in the window into an off-screen view, which never learns its new size
// and stretches its first frame to fit. AppKit wants these on the main thread, so each setter runs
// there through performSelectorOnMainThread.
const load = () => {
  const { selector, findClass, send } = loadObjc();

  const perform = dlopen(OBJC_LIBRARY, {
    objc_msgSend: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.bool],
      returns: FFIType.void,
    },
  });

  // NSColor's colorWithSRGBRed:green:blue:alpha:, whose components are CGFloats.
  const rgb = dlopen(OBJC_LIBRARY, {
    objc_msgSend: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.f64, FFIType.f64, FFIType.f64, FFIType.f64],
      returns: FFIType.ptr,
    },
  });

  const onMain = selector('performSelectorOnMainThread:withObject:waitUntilDone:');
  const color = findClass('NSColor');

  const background = (window: Pointer, fill: ReturnType<typeof send>) =>
    perform.symbols.objc_msgSend(window, onMain, selector('setBackgroundColor:'), fill, false);

  return {
    clear: (window: Pointer) => {
      background(window, send(color, selector('clearColor')));
      // A nil object reads as NO for these BOOL setters.
      perform.symbols.objc_msgSend(window, onMain, selector('setOpaque:'), null, false);
      perform.symbols.objc_msgSend(window, onMain, selector('setHasShadow:'), null, false);
    },
    fill: (window: Pointer, [red, green, blue]: readonly [number, number, number]) =>
      background(
        window,
        rgb.symbols.objc_msgSend(
          color,
          selector('colorWithSRGBRed:green:blue:alpha:'),
          red / 255,
          green / 255,
          blue / 255,
          1,
        ),
      ),
  };
};

const channels = (hex: string) => {
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);

  if (!match) return undefined;

  const channel = (index: number) => Number.parseInt(match[index] ?? '0', 16);

  return [channel(1), channel(2), channel(3)] satisfies [number, number, number];
};

/**
 * Draws the window in the launch colour before its web view has painted, which takes a few hundred
 * milliseconds, so the window shows at once rather than see-through and empty.
 */
export const fillWindowBackground = (window: Pointer | null, hex: string) => {
  const rgb = channels(hex);

  if (!window || !rgb || process.platform !== 'darwin') return;

  try {
    load().fill(window, rgb);
  } catch (error) {
    console.error(
      `Visor window draws no launch colour. ${error instanceof Error ? error.message : 'macOS refused it.'}`,
    );
  }
};

export const clearWindowBackground = (window: Pointer | null) => {
  if (!window || process.platform !== 'darwin') return;

  try {
    load().clear(window);
  } catch (error) {
    console.error(
      `Visor window stays opaque. ${error instanceof Error ? error.message : 'macOS refused it.'}`,
    );
  }
};
