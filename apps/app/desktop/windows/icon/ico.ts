import { eyeIconPng } from '@visor/brand/icon/eye-icon.node';

const HEADER = 6;
const ENTRY = 16;

// oxlint-disable-next-line visor/comments -- title bars, the taskbar and the desktop ask for 16, 24, 32 and 48 pixels, times the display's scale
const SIZES = [16, 20, 24, 28, 30, 32, 36, 40, 42, 48, 60, 64, 72, 96, 256];

// oxlint-disable-next-line visor/comments -- Electrobun loads a tray icon at twice the size Windows shows it
const TRAY_SIZES = [32, 40, 48, 56, 64];
const TRAY_DOT = 2;

type Picture = { size: number; png: Uint8Array };

const ico = (pictures: readonly Picture[]) => {
  const directory = Buffer.alloc(HEADER + ENTRY * pictures.length);
  let offset = directory.length;

  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(pictures.length, 4);

  pictures.forEach(({ size, png }, index) => {
    const entry = HEADER + ENTRY * index;

    // oxlint-disable-next-line visor/comments -- the icon format writes 256 as 0, since a side is one byte
    directory.set([size % 256, size % 256], entry);
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(png.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });

  return Buffer.concat([directory, ...pictures.map(({ png }) => png)]);
};

export const appIco = (accent: string) =>
  ico(SIZES.map((size) => ({ size, png: eyeIconPng(size, accent) })));

export const trayIco = (accent: string) =>
  ico(TRAY_SIZES.map((size) => ({ size, png: eyeIconPng(size, accent, TRAY_DOT) })));
