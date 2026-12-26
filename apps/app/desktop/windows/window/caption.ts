import { dlopen, FFIType, ptr } from 'bun:ffi';

import { channels } from '@visor/shared/appearance/themes';
import type { BrowserWindow } from 'electrobun/main';

import { system32 } from '../system/system32';

const CAPTION_COLOR = 35;
const TEXT_COLOR = 36;
const SET_ICON = 0x80;
const ICON_IMAGE = 1;
const FROM_FILE = 0x10;
const SMALL = { slot: 0, widthMetric: 49 };
const LARGE = { slot: 1, widthMetric: 11 };

export type PaintCaption = (
  window: Pick<BrowserWindow, 'ptr'>,
  colors: { bar: string; text: string },
) => void;

export const captionPainter = (iconFile: string): PaintCaption => {
  const { symbols: desktop } = dlopen(system32('dwmapi.dll'), {
    DwmSetWindowAttribute: {
      args: [FFIType.ptr, FFIType.u32, FFIType.ptr, FFIType.u32],
      returns: FFIType.i32,
    },
  });

  const { symbols: user } = dlopen(system32('user32.dll'), {
    GetSystemMetrics: { args: [FFIType.i32], returns: FFIType.i32 },
    LoadImageW: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.u32, FFIType.i32, FFIType.i32, FFIType.u32],
      returns: FFIType.ptr,
    },
    PostMessageW: {
      args: [FFIType.ptr, FFIType.u32, FFIType.u64, FFIType.ptr],
      returns: FFIType.i32,
    },
  });

  const file = ptr(Buffer.from(`${iconFile}\0`, 'utf16le'));

  const icons = [SMALL, LARGE].map(({ slot, widthMetric }) => {
    const size = user.GetSystemMetrics(widthMetric);

    return { slot, icon: user.LoadImageW(null, file, ICON_IMAGE, size, size, FROM_FILE) };
  });

  return (window, { bar, text }) => {
    const handle = window.ptr;

    if (!handle) return;

    const paint = (part: number, color: string) => {
      const value = new Uint8Array([...channels(color), 0]);

      desktop.DwmSetWindowAttribute(handle, part, ptr(value), value.byteLength);
    };

    paint(CAPTION_COLOR, bar);
    paint(TEXT_COLOR, text);

    for (const { slot, icon } of icons) user.PostMessageW(handle, SET_ICON, slot, icon);
  };
};
