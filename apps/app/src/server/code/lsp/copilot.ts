import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { CopilotServerStatus } from '@visor/shared/code/copilot';
import { RequestError } from '@visor/shared/responses';

// copilot.test.ts keeps these in step with bun.lock.
export const COPILOT_SERVER: {
  version: string;
  integrity: Readonly<Partial<Record<string, string>>>;
} = {
  version: '1.578.0',
  integrity: {
    'darwin-arm64':
      'sha512-geZvDBJKa6bCtqE/xPOlk2HxBAI4umEkC/Cs6z85zQtZfKkfL32K84iooMq9sg7pCRs4azq39KaOI8+g8KyqVQ==',
    'linux-x64':
      'sha512-e/hzYID+/utJvkjkIYd02rmnzh+u3YgpE9nMXrLaGPPtZi8SyJnTnDjhYIVchbCpxNRLbQl2velZWjOAEFapng==',
  },
};

const BINARY = 'copilot-language-server';

const packageName = (platform: string) => `@github/copilot-language-server-${platform}`;

const tarball = (platform: string) =>
  `https://registry.npmjs.org/${packageName(platform)}/-/copilot-language-server-${platform}-${COPILOT_SERVER.version}.tgz`;

const integrityOf = (bytes: Uint8Array) =>
  `sha512-${createHash('sha512').update(bytes).digest('base64')}`;

const installedInCheckout = (platform: string) => {
  try {
    return join(
      dirname(Bun.resolveSync(`${packageName(platform)}/package.json`, import.meta.dir)),
      BINARY,
    );
  } catch {
    // A release doesn't carry it.

    return undefined;
  }
};

// oxlint-disable-next-line visor/comments -- GitHub ships no checksum for some platforms
/** A platform's package and the checksum it has to match, which is missing where GitHub builds none. */
type CopilotTarget = { platform: string; integrity?: string };

const hostTarget = (): CopilotTarget => {
  const platform = `${process.platform}-${process.arch}`;
  const integrity = COPILOT_SERVER.integrity[platform];

  return { platform, ...(integrity ? { integrity } : {}) };
};

type CopilotOptions = {
  folder: string;
  download?: typeof fetch;
  target?: CopilotTarget;
  checkout?: (platform: string) => string | undefined;
};

const unpackServer = async (bytes: Uint8Array, directory: string, downloaded: string) => {
  const part = join(directory, `.${randomUUID()}.part`);

  try {
    await new Bun.Archive(bytes).extract(part);
    await chmod(join(part, 'package', BINARY), 0o755);
    await rename(join(part, 'package'), dirname(downloaded));
  } finally {
    await rm(part, { recursive: true, force: true });
  }

  for (const entry of await readdir(directory)) {
    if (entry !== COPILOT_SERVER.version) {
      await rm(join(directory, entry), { recursive: true, force: true });
    }
  }
};

// A release leaves the server out for its size, and downloads it only when the owner asks.
export const createCopilotServer = ({
  folder: directory,
  download = fetch,
  target: { platform, integrity } = hostTarget(),
  checkout = installedInCheckout,
}: CopilotOptions) => {
  const downloaded = join(directory, COPILOT_SERVER.version, BINARY);
  let installing: Promise<void> | undefined;
  let progress: { received: number; total?: number } | undefined;
  let failed: string | undefined;

  const readBody = async (response: Response) => {
    const total = Number(response.headers.get('content-length')) || undefined;
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];

    progress = { received: 0, ...(total ? { total } : {}) };

    if (!reader) return new Uint8Array(await response.arrayBuffer());

    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      chunks.push(chunk.value);
      progress.received += chunk.value.length;
    }

    return Bun.concatArrayBuffers(chunks, Infinity, true);
  };

  const binary = () => checkout(platform) ?? (existsSync(downloaded) ? downloaded : undefined);

  const status = (): CopilotServerStatus => {
    if (checkout(platform)) return { state: 'ready' };

    if (existsSync(downloaded)) return { state: 'ready', downloaded: true };

    if (!integrity) return { state: 'unsupported' };

    if (installing) return { state: 'downloading', ...progress };

    return { state: 'missing', ...(failed ? { error: failed } : {}) };
  };

  const fetchAndUnpack = async (expected: string) => {
    const response = await download(tarball(platform), { signal: AbortSignal.timeout(600_000) });

    if (!response.ok) throw new Error('Couldn’t download the Copilot language server.');

    const bytes = await readBody(response);

    if (integrityOf(bytes) !== expected) {
      throw new Error('The Copilot language server didn’t match its published checksum.');
    }

    await unpackServer(bytes, directory, downloaded);
  };

  const install = () => {
    if (binary()) return Promise.resolve();

    if (!integrity) {
      return Promise.reject(new Error('GitHub has no Copilot language server for this computer.'));
    }

    installing ??= mkdir(directory, { recursive: true })
      .then(() => fetchAndUnpack(integrity))
      .then(
        () => {
          failed = undefined;
        },
        (error: unknown) => {
          failed = error instanceof Error ? error.message : String(error);

          throw error;
        },
      )
      .finally(() => {
        installing = undefined;
        progress = undefined;
      });

    return installing;
  };

  const remove = async () => {
    if (installing) {
      throw new RequestError('unavailable', 'Wait for the download to finish.');
    }

    failed = undefined;
    await rm(directory, { recursive: true, force: true });
  };

  return { binary, status, install, remove };
};

export type CopilotServer = ReturnType<typeof createCopilotServer>;
