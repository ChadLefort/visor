import { dlopen, FFIType, ptr } from 'bun:ffi';
import type { Pointer } from 'bun:ffi';

import { system32 } from '../system/system32';
import { guid, openCom, receive, succeeded, wide } from './com';
import type { WindowsObject } from './com';

const { ptr: POINTER, i32: I32, u32: U32, void: NOTHING } = FFIType;

const SHELL_LINK = guid('00021401-0000-0000-C000-000000000046');

const LINK = {
  id: guid('000214F9-0000-0000-C000-000000000046'),
  target: 3,
  icon: 16,
  setIcon: 17,
};

const FILE = { id: guid('0000010B-0000-0000-C000-000000000046'), load: 5, save: 6 };

const PROPERTIES = { id: guid('886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99'), set: 6, commit: 7 };

const APP_PROPERTIES = guid('9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3');
const APP = { command: 2, icon: 3, name: 4, id: 5 };

const FOLDERS = { programs: 0x02, desktop: 0x10, roaming: 0x1a };

const LONGEST_PATH = 1024;
const READ_AND_WRITE = 2;
const TEXT = 31;
const VALUE_SIZE = 24;
const ITEM_CHANGED = 0x20_00;
const BY_PATH = 5;
const ICONS_CHANGED = 0x8_00_00_00;
const WHEN_DELIVERED = 0x10_00;

const property = (place: number) => {
  const key = Buffer.alloc(20);

  APP_PROPERTIES.copy(key);
  key.writeUInt32LE(place, 16);

  return key;
};

const textValue = (text: string) => {
  const characters = wide(text);
  const value = Buffer.alloc(VALUE_SIZE + characters.length);

  characters.copy(value, VALUE_SIZE);
  value.writeUInt16LE(TEXT, 0);
  value.writeBigUInt64LE(BigInt(ptr(value) + VALUE_SIZE), 8);

  return value;
};

const filled = (fill: (path: Buffer) => void) => {
  const path = Buffer.alloc(LONGEST_PATH * 2);

  fill(path);

  const text = path.toString('utf16le');

  return text.slice(0, text.indexOf('\0'));
};

const setProperties = (object: WindowsObject, values: readonly (readonly [number, string])[]) => {
  for (const [place, text] of values) {
    object.call('name the app', PROPERTIES.set, property(place), textValue(text));
  }

  object.call('keep the app’s name', PROPERTIES.commit);
};

export type AppIdentity = { id: string; name: string; launcher: string };

export type Shortcut = { target: string; icon: string };

export const openShell = () => {
  const com = openCom();

  const { symbols } = dlopen(system32('shell32.dll'), {
    SHGetFolderPathW: { args: [POINTER, I32, POINTER, U32, POINTER], returns: I32 },
    SHGetPropertyStoreForWindow: { args: [POINTER, POINTER, POINTER], returns: I32 },
    SHUpdateImageW: { args: [POINTER, I32, U32, I32], returns: NOTHING },
    Shell_GetCachedImageIndexW: { args: [POINTER, I32, U32], returns: I32 },
    SHChangeNotify: { args: [I32, U32, POINTER, POINTER], returns: NOTHING },
  });

  const openShortcut = (path: string) => {
    const link = com.create('open a shortcut', SHELL_LINK, LINK.id);

    using file = link.as(FILE.id);

    file.call('read a shortcut', FILE.load, wide(path), READ_AND_WRITE);

    return link;
  };

  return {
    folder: (name: keyof typeof FOLDERS) =>
      filled((path) =>
        succeeded('find a folder', symbols.SHGetFolderPathW(null, FOLDERS[name], null, 0, path)),
      ),
    // oxlint-disable-next-line visor/comments -- https://learn.microsoft.com/windows/win32/properties/props-system-appusermodel-id wants the id last
    /** Names the window on the taskbar, and says what pinning it there opens. */
    identifyWindow: (window: Pointer, { id, name, launcher }: AppIdentity, icon: string) => {
      using properties = receive('name the window', (slot) =>
        symbols.SHGetPropertyStoreForWindow(window, PROPERTIES.id, slot),
      );

      setProperties(properties, [
        [APP.command, `"${launcher}"`],
        [APP.name, name],
        [APP.icon, `${icon},0`],
        [APP.id, id],
      ]);
    },
    // oxlint-disable-next-line visor/comments -- Explorer keeps a pinned button's picture until its icon cache is dropped and the button is told, in that order
    /** Has the taskbar and the desktop read an icon file again. */
    redrawIcon: (path: string) => {
      const file = wide(path);

      symbols.SHChangeNotify(ICONS_CHANGED, WHEN_DELIVERED, null, null);
      symbols.SHUpdateImageW(file, 0, 0, symbols.Shell_GetCachedImageIndexW(file, 0, 0));
    },
    readShortcut: (path: string): Shortcut => {
      using link = openShortcut(path);

      return {
        target: filled((text) =>
          link.call('read a shortcut', LINK.target, text, LONGEST_PATH, null, 0),
        ),
        icon: filled((text) =>
          link.call('read a shortcut', LINK.icon, text, LONGEST_PATH, Buffer.alloc(4)),
        ),
      };
    },
    changeShortcut: (path: string, { id }: AppIdentity, icon: string) => {
      using link = openShortcut(path);
      using properties = link.as(PROPERTIES.id);
      using file = link.as(FILE.id);

      link.call('change a shortcut', LINK.setIcon, wide(icon), 0);
      setProperties(properties, [[APP.id, id]]);
      file.call('save a shortcut', FILE.save, wide(path), 1);
      symbols.SHChangeNotify(ITEM_CHANGED, BY_PATH, wide(path), null);
    },
  };
};

export type Shell = ReturnType<typeof openShell>;
