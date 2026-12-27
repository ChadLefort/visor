import { dlopen, FFIType, linkSymbols, read } from 'bun:ffi';
import type { Pointer } from 'bun:ffi';

import { system32 } from '../system/system32';

const { ptr: POINTER, i32: I32, u32: U32 } = FFIType;

const POINTER_SIZE = 8;
const APARTMENT_THREADED = 2;
const IN_PROCESS = 1;
const ASK = 0;
const RELEASE = 2;

type Address = Pointer | bigint;

type Argument = Address | Buffer | number | null;

export const wide = (text: string) => Buffer.from(`${text}\0`, 'utf16le');

export const guid = (text: string) => {
  const [first = '', second = '', third = '', ...rest] = text.split('-');
  const bytes = Buffer.alloc(16);

  bytes.writeUInt32LE(Number.parseInt(first, 16), 0);
  bytes.writeUInt16LE(Number.parseInt(second, 16), 4);
  bytes.writeUInt16LE(Number.parseInt(third, 16), 6);
  bytes.write(rest.join(''), 8, 'hex');

  return bytes;
};

export const succeeded = (what: string, result: number) => {
  if (result < 0) {
    throw new Error(`Windows could not ${what} (0x${(result >>> 0).toString(16)}).`);
  }
};

const windowsObject = (address: Address) => {
  const table = read.u64(address, 0);

  const call = (place: number, ...args: Argument[]) => {
    const library = linkSymbols({
      method: {
        ptr: read.u64(table, place * POINTER_SIZE),
        args: [POINTER, ...args.map((arg) => (typeof arg === 'number' ? I32 : POINTER))],
        returns: I32,
      },
    });

    try {
      return library.symbols.method(address, ...args);
    } finally {
      library.close();
    }
  };

  return {
    call: (what: string, place: number, ...args: Argument[]) =>
      succeeded(what, call(place, ...args)),
    as: (id: Buffer): WindowsObject => receive('use a shortcut', (slot) => call(ASK, id, slot)),
    [Symbol.dispose]: () => void call(RELEASE),
  };
};

export type WindowsObject = {
  call: (what: string, place: number, ...args: Argument[]) => void;
  as: (id: Buffer) => WindowsObject;
  [Symbol.dispose]: () => void;
};

export const receive = (what: string, ask: (slot: Buffer) => number): WindowsObject => {
  const slot = Buffer.alloc(POINTER_SIZE);

  succeeded(what, ask(slot));

  return windowsObject(slot.readBigUInt64LE());
};

export const openCom = () => {
  const { symbols } = dlopen(system32('ole32.dll'), {
    CoInitializeEx: { args: [POINTER, U32], returns: I32 },
    CoCreateInstance: { args: [POINTER, POINTER, U32, POINTER, POINTER], returns: I32 },
  });

  symbols.CoInitializeEx(null, APARTMENT_THREADED);

  return {
    create: (what: string, kind: Buffer, id: Buffer) =>
      receive(what, (slot) => symbols.CoCreateInstance(kind, null, IN_PROCESS, id, slot)),
  };
};
