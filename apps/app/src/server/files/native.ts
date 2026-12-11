import { CString, dlopen, ptr, read, toArrayBuffer } from 'bun:ffi';
import { closeSync } from 'node:fs';
import { getSystemErrorName } from 'node:util';

const mac = process.platform === 'darwin';

if (!mac && process.platform !== 'linux') {
  throw new Error('File capabilities require macOS or Linux.');
}

const library = mac ? '/usr/lib/libSystem.B.dylib' : 'libc.so.6';

const { symbols } = dlopen(library, {
  // Apple arm64 reads openat's variadic mode from the stack; other ABIs use its fourth argument.
  openat: {
    args: ['i32', 'ptr', 'i32', 'u32', 'i32', 'i32', 'i32', 'i32', 'u32'],
    returns: 'i32',
  },
  mkdirat: { args: ['i32', 'ptr', 'u32'], returns: 'i32' },
  unlinkat: { args: ['i32', 'ptr', 'i32'], returns: 'i32' },
  [mac ? 'renameatx_np' : 'renameat2']: {
    args: ['i32', 'ptr', 'i32', 'ptr', 'u32'],
    returns: 'i32',
  },
  [mac ? '__error' : '__errno_location']: { args: [], returns: 'ptr' },
  lseek: { args: ['i32', 'i64', 'i32'], returns: 'i64' },
  dup: { args: ['i32'], returns: 'i32' },
  fdopendir: { args: ['i32'], returns: 'ptr' },
  readdir: { args: ['ptr'], returns: 'ptr' },
  rewinddir: { args: ['ptr'], returns: 'void' },
  closedir: { args: ['ptr'], returns: 'i32' },
});

const errno = () => {
  const pointer = symbols[mac ? '__error' : '__errno_location']();

  if (!pointer) throw new Error('Unable to read native errno pointer.');

  return new Int32Array(toArrayBuffer(pointer, 0, 4));
};

const checked = (result: number) => {
  if (result !== -1) return result;

  const code = getSystemErrorName(-(errno()[0] ?? 0));

  throw Object.assign(new Error(`File access failed: ${code}`), { code });
};

const nameBytes = (name: string) => {
  if (!name || name.includes('\0') || name.includes('/') || name === '..') {
    throw new Error('Invalid file component.');
  }

  return Buffer.from(`${name}\0`);
};

export const nativeOpen = (parent: number, name: string, flags: number, mode = 0o600) => {
  const bytes = nameBytes(name);
  const cloexec = mac ? 0x1_00_00_00 : 0x8_00_00;

  return checked(symbols.openat(parent, ptr(bytes), flags | cloexec, mode, 0, 0, 0, 0, mode));
};

export const nativeRewind = (fd: number) => checked(Number(symbols.lseek(fd, 0, 0)));

export const nativeMkdir = (parent: number, name: string, mode = 0o700) =>
  checked(symbols.mkdirat(parent, ptr(nameBytes(name)), mode));

export const nativeRemove = (parent: number, name: string, directory = false) =>
  checked(symbols.unlinkat(parent, ptr(nameBytes(name)), directory ? (mac ? 0x80 : 0x2_00) : 0));

export const nativeMove = (
  from: number,
  name: string,
  to: number,
  destination: string,
  operation: 'exclusive' | 'replace' = 'exclusive',
) => {
  const source = nameBytes(name);
  const target = nameBytes(destination);

  // Darwin and Linux assign different values to their atomic rename flags.
  const flag = { exclusive: mac ? 4 : 1, replace: 0 }[operation];

  return checked(
    Number(symbols[mac ? 'renameatx_np' : 'renameat2'](from, ptr(source), to, ptr(target), flag)),
  );
};

export const nativeEntries = (fd: number) => {
  const duplicate = checked(symbols.dup(fd));
  const directory = symbols.fdopendir(duplicate);

  if (!directory) {
    try {
      checked(-1);
    } finally {
      closeSync(duplicate);
    }
  }

  symbols.rewinddir(directory);

  const entries: { name: string; directory: boolean }[] = [];
  const lastError = errno();
  const nameOffset = mac ? 21 : 19;
  const typeOffset = mac ? 20 : 18;

  try {
    for (;;) {
      lastError[0] = 0;

      const entry = symbols.readdir(directory);

      if (!entry) {
        if (lastError[0]) checked(-1);

        return entries;
      }

      // These are the dirent layouts in Darwin and glibc's 64-bit ABI.
      const name = new CString(entry, nameOffset).toString();
      const type = read.u8(entry, typeOffset);

      if (name !== '.' && name !== '..') entries.push({ name, directory: type === 4 });
    }
  } finally {
    symbols.closedir(directory);
  }
};
