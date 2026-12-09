import {
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  fsyncSync,
  ftruncateSync,
  openSync,
  readlinkSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { err, FileError, ok } from '@earendil-works/pi-durable/env';
import type { Result } from '@earendil-works/pi-durable/env';
import { errorCode, isMissing } from '@visor/shared/fs-errors';

import {
  nativeEntries,
  nativeMkdir,
  nativeMove,
  nativeOpen,
  nativeRemove,
  nativeRewind,
} from './native';

// Callers hold handles by inference, as `using file = directory.open(name)`, which Fallow's
// syntactic analysis doesn't follow, so the members only they use carry an unused-member marker.
export class Handle {
  constructor(
    private descriptor: number,
    readonly path: string,
  ) {}

  get fd() {
    if (this.descriptor < 0) throw new Error('File handle is closed.');

    return this.descriptor;
  }

  stat = async () => fstatSync(this.fd);

  // fallow-ignore-next-line unused-class-member -- See the class.
  bytes = async (limit: number) => {
    // Bun slices still read from the descriptor's current offset.
    nativeRewind(this.fd);

    const blob = Bun.file(this.fd).slice(0, limit + 1);
    const bytes = Buffer.from(await blob.arrayBuffer());

    if (bytes.length > limit) throw new Error('File exceeds the read limit.');

    return bytes;
  };

  // fallow-ignore-next-line unused-class-member -- See the class.
  write = (bytes: Uint8Array, mode?: number) => {
    nativeRewind(this.fd);
    writeFileSync(this.fd, bytes);
    ftruncateSync(this.fd, bytes.length);

    if (mode !== undefined) fchmodSync(this.fd, mode);

    fsyncSync(this.fd);
  };

  // fallow-ignore-next-line unused-class-member -- See the class.
  copyTo = async (destination: Handle) => {
    nativeRewind(this.fd);
    await Bun.write(Bun.file(destination.fd), Bun.file(this.fd).slice(0, fstatSync(this.fd).size));
    fchmodSync(destination.fd, fstatSync(this.fd).mode);
    fsyncSync(destination.fd);
  };

  child = (name: string, create = false): Handle => {
    if (create) {
      try {
        nativeMkdir(this.fd, name, 0o777);
      } catch (error) {
        if (errorCode(error) !== 'EEXIST') throw error;
      }
    }

    return new Handle(
      nativeOpen(this.fd, name, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW),
      join(this.path, name),
    );
  };

  open = (name: string, access: 'r' | 'r+' | 'w' | 'wx' = 'r', mode = 0o600) => {
    const flags = {
      r: constants.O_RDONLY,
      'r+': constants.O_RDWR,
      w: constants.O_WRONLY | constants.O_CREAT,
      wx: constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
    };

    let fd: number | undefined;

    try {
      fd = nativeOpen(
        this.fd,
        name,
        flags[access] | constants.O_NOFOLLOW | constants.O_NONBLOCK,
        mode,
      );

      if (!fstatSync(fd).isFile()) throw new Error('Choose a regular file.');

      return new Handle(fd, join(this.path, name));
    } catch (error) {
      if (fd !== undefined) closeSync(fd);

      throw error;
    }
  };

  // fallow-ignore-next-line unused-class-member -- See the class.
  isDirectory = (name: string) => {
    try {
      this.child(name).close();

      return true;
    } catch (error) {
      if (['ENOTDIR', 'ELOOP'].includes(errorCode(error) ?? '')) return false;

      throw error;
    }
  };

  // fallow-ignore-next-line unused-class-member -- See the class.
  entries = () => nativeEntries(this.fd);

  // fallow-ignore-next-line unused-class-member -- See the class.
  mkdir = (name: string, mode = 0o777) => nativeMkdir(this.fd, name, mode);

  remove = (name: string, directory = false) => nativeRemove(this.fd, name, directory);

  // fallow-ignore-next-line unused-class-member -- See the class.
  discard = (name: string) => {
    try {
      this.remove(name);
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  };

  move = (
    name: string,
    destination: Handle,
    to: string,
    operation: 'exclusive' | 'replace' = 'exclusive',
  ) => nativeMove(this.fd, name, destination.fd, to, operation);

  [Symbol.dispose] = () => this.close();

  close = () => {
    if (this.descriptor < 0) return;

    const descriptor = this.descriptor;

    this.descriptor = -1;
    closeSync(descriptor);
  };
}

export class FileAccessDenied extends Error {}

type FilePolicy = (path: string, write: boolean) => void | Promise<void>;

export const canonicalPath = (path: string): string => {
  try {
    return realpathSync(path);
  } catch (error) {
    if (!isMissing(error)) throw error;

    try {
      const link = readlinkSync(path);

      return canonicalPath(resolve(dirname(path), link));
    } catch (linkError) {
      if (!isMissing(linkError) && errorCode(linkError) !== 'EINVAL') {
        throw linkError;
      }
    }

    const parent = dirname(path);

    if (parent === path) throw error;

    return join(canonicalPath(parent), basename(path));
  }
};

export const pinDirectory = (absolute: string, create = false) => {
  let directory = new Handle(openSync('/', constants.O_RDONLY | constants.O_DIRECTORY), '/');

  try {
    for (const component of absolute.split('/').filter(Boolean)) {
      const next = directory.child(component, create);

      directory.close();
      directory = next;
    }

    return directory;
  } catch (error) {
    directory.close();
    throw error;
  }
};

export const openDirectory = async (path: string, create = false) =>
  pinDirectory(canonicalPath(path), create);

const allowed = async (path: string, policy?: FilePolicy, write = false) => {
  const absolute = resolve(path);

  await policy?.(absolute, write);

  const target = canonicalPath(absolute);

  await policy?.(target, write);

  return target;
};

const openFileAccess = async (path: string, policy?: FilePolicy, write = false) => {
  const target = await allowed(path, policy, write);
  using directory = pinDirectory(dirname(target), write);

  return directory.open(basename(target), write ? 'w' : 'r', 0o666);
};

export const readAccess = async (path: string, limit: number, policy?: FilePolicy) => {
  using file = await openFileAccess(path, policy);

  return await file.bytes(limit);
};

type Environment = NonNullable<ToolExecutionApi['env']>;

export const fileEnvironment = (env: Environment, policy?: FilePolicy): Environment => {
  const access = async <T>(
    path: string,
    context: Context,
    use: (file: Handle) => T | Promise<T>,
    write = false,
  ): Promise<Result<T, FileError>> => {
    try {
      context.abortSignal?.throwIfAborted();

      const target = await env.absolutePath(path, context);

      if (!target.ok) throw target.error;

      using file = await openFileAccess(target.value, policy, write);

      return ok(await use(file));
    } catch (error) {
      if (error instanceof FileAccessDenied) throw error;

      return err(
        new FileError(
          isMissing(error) ? 'not_found' : 'invalid',
          String(error instanceof Error ? error.message : error),
          path,
          error instanceof Error ? error : undefined,
        ),
      );
    }
  };

  // Directories and links describe themselves as before, once the policy allows the path.
  const described =
    <T>(ask: (path: string, context: Context) => Promise<Result<T, FileError>>) =>
    async (path: string, context: Context) => {
      const target = await env.absolutePath(path, context);

      if (target.ok) await allowed(target.value, policy);

      return ask(path, context);
    };

  const overrides: Partial<Environment> = {
    readBinaryFile: (path, context) => access(path, context, (file) => file.bytes(Infinity)),
    // Keeping a BOM means an edit writes it back.
    readTextFile: (path, context) =>
      access(path, context, async (file) =>
        new TextDecoder('utf-8', { ignoreBOM: true }).decode(await file.bytes(Infinity)),
      ),
    writeFile: (path, content, context) =>
      access(
        path,
        context,
        (file) => file.write(typeof content === 'string' ? Buffer.from(content) : content),
        true,
      ),
    exists: described((path, context) => env.exists(path, context)),
    fileInfo: described((path, context) => env.fileInfo(path, context)),
    openBinaryReader: (path, _options, context) =>
      access(path, context, async (file) => {
        const reader = await env.openBinaryReader(`/dev/fd/${file.fd}`, undefined, context);

        if (!reader.ok) throw reader.error;

        return reader.value;
      }),
  };

  return new Proxy(env, {
    get: (target, key): unknown => {
      const value: unknown = Reflect.get(overrides, key) ?? Reflect.get(target, key);

      if (typeof value !== 'function') return value;

      return value.bind(target);
    },
  });
};
