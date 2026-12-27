import { dlopen, FFIType, ptr } from 'bun:ffi';
import type { Pointer } from 'bun:ffi';

import type { BrowserWindow } from 'electrobun/main';

import { system32 } from '../system/system32';

const { ptr: POINTER, u32: U32, i32: I32, u64: U64, i64: I64 } = FFIType;

const openUser32 = () =>
  dlopen(system32('user32.dll'), {
    GetSystemMetrics: { args: [I32], returns: I32 },
    GetWindowLongPtrW: { args: [POINTER, I32], returns: I64 },
    LoadImageW: { args: [POINTER, POINTER, U32, I32, I32, U32], returns: POINTER },
    PostMessageW: { args: [POINTER, U32, U64, POINTER], returns: I32 },
    SetWindowLongPtrW: { args: [POINTER, I32, I64], returns: I64 },
  }).symbols;

type User32 = ReturnType<typeof openUser32>;

const SET_ICON = 0x80;
const ICON_IMAGE = 1;
const FROM_FILE = 0x10;
const SMALL = { slot: 0, widthMetric: 49 };
const LARGE = { slot: 1, widthMetric: 11 };

const iconSetter = (user32: User32, iconFile: string) => {
  const file = ptr(Buffer.from(`${iconFile}\0`, 'utf16le'));

  const icons = [SMALL, LARGE].map(({ slot, widthMetric }) => {
    const size = user32.GetSystemMetrics(widthMetric);

    return { slot, icon: user32.LoadImageW(null, file, ICON_IMAGE, size, size, FROM_FILE) };
  });

  return (handle: Pointer) => {
    for (const { slot, icon } of icons) user32.PostMessageW(handle, SET_ICON, slot, icon);
  };
};

const STYLE = -16;
const SYSTEM_MENU_AND_BOXES = 0x08_00_00n | 0x02_00_00n | 0x01_00_00n;

// oxlint-disable-next-line visor/comments -- Electrobun's window without a title bar leaves these out, and Windows then won't snap or maximize it
/** Lets Windows snap, maximize and minimize a window that draws its own buttons. */
const allowSnap = (user32: User32, handle: Pointer) => {
  const style = BigInt(user32.GetWindowLongPtrW(handle, STYLE));

  user32.SetWindowLongPtrW(handle, STYLE, style | SYSTEM_MENU_AND_BOXES);
};

export type FinishWindow = (window: Pick<BrowserWindow, 'ptr'>) => void;

export const windowFinisher = (iconFile: string): FinishWindow => {
  const user32 = openUser32();
  const setIcon = iconSetter(user32, iconFile);

  return ({ ptr: handle }) => {
    if (!handle) return;

    allowSnap(user32, handle);
    setIcon(handle);
  };
};
