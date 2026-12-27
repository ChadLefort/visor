import { dlopen, FFIType } from 'bun:ffi';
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
const TITLE_BAR_ICON_WIDTH = 49;

// oxlint-disable-next-line visor/comments -- the taskbar shows 24 pixels where a title bar shows 16, and blurs an icon of the 32 that Windows calls large
const SLOTS = [
  { slot: 0, scale: 1 },
  { slot: 1, scale: 1.5 },
];

const loadIcon = (user32: User32, file: string) => {
  const path = Buffer.from(`${file}\0`, 'utf16le');

  return SLOTS.map(({ slot, scale }) => {
    const size = Math.round(user32.GetSystemMetrics(TITLE_BAR_ICON_WIDTH) * scale);

    return { slot, icon: user32.LoadImageW(null, path, ICON_IMAGE, size, size, FROM_FILE) };
  });
};

const STYLE = -16;
const SYSTEM_MENU_AND_BOXES = 0x08_00_00n | 0x02_00_00n | 0x01_00_00n;

// oxlint-disable-next-line visor/comments -- Electrobun's window without a title bar leaves these out, and Windows then won't snap or maximize it
/** Lets Windows snap, maximize and minimize a window that draws its own buttons. */
const allowSnap = (user32: User32, handle: Pointer) => {
  const style = BigInt(user32.GetWindowLongPtrW(handle, STYLE));

  user32.SetWindowLongPtrW(handle, STYLE, style | SYSTEM_MENU_AND_BOXES);
};

type AppWindow = Pick<BrowserWindow, 'ptr' | 'on'>;

export type FinishWindow = (window: AppWindow) => void;

type Identify = (handle: Pointer, icon: string) => void;

export const createWindowFinisher = (identify: Identify, firstIcon: string) => {
  const user32 = openUser32();
  const open = new Set<Pointer>();
  let file = firstIcon;
  let icons = loadIcon(user32, file);

  const dress = (handle: Pointer) => {
    identify(handle, file);

    for (const { slot, icon } of icons) user32.PostMessageW(handle, SET_ICON, slot, icon);
  };

  const finish: FinishWindow = (window) => {
    const { ptr: handle } = window;

    if (!handle) return;

    open.add(handle);
    window.on('close', () => open.delete(handle));
    allowSnap(user32, handle);
    dress(handle);
  };

  return {
    finish,
    setIcon: (next: string) => {
      file = next;
      icons = loadIcon(user32, file);
      open.forEach(dress);
    },
  };
};
