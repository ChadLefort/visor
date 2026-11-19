import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { CopilotServerStatus } from '@visor/shared/code/copilot';
import { WorkflowControlError } from '@visor/shared/responses';

// copilot.test.ts keeps these in step with bun.lock.
export const COPILOT_SERVER = {
  version: '1.570.0',
  integrity: {
    'darwin-arm64':
      'sha512-PpZwUayu6G75jsRA2rnjkueOvuDdB1Kl7/3Cfhfgy7ElSaFicRrP+S6ITHGIe8G1SfFn5pKgDv7FS1WHMlqhZg==',
    'linux-x64':
      'sha512-oGEb0LaTYgnhptTDcSR/Jv66cukO+h9U/hUWVfTBtWQzrjlvDz6VBi+YqiSh52Fdcv1PCogMiqEUS6YUkIfCZg==',
  } as Record<string, string>,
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

type CopilotOptions = {
  folder: string;
  download?: typeof fetch;
  platform?: string;
  checkout?: (platform: string) => string | undefined;
};

// A release leaves the server out for its size, and downloads it only when the owner asks.
export const createCopilotServer = ({
  folder,
  download = fetch,
  platform = `${process.platform}-${process.arch}`,
  checkout = installedInCheckout,
}: CopilotOptions) => {
  const downloaded = join(folder, COPILOT_SERVER.version, BINARY);
  const integrity = COPILOT_SERVER.integrity[platform];
  let installing: Promise<void> | undefined;
  let progress: { received: number; total?: number } | undefined;
  let failed: string | undefined;

  // Read as it arrives, so the status can say how far along the download is.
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

    if (integrityOf(bytes) !== expected)
      throw new Error('The Copilot language server didn’t match its published checksum.');

    const part = join(folder, `.${randomUUID()}.part`);

    try {
      await new Bun.Archive(bytes).extract(part);
      // npm packs every package under `package/`, and doesn't promise the server's mode.
      await chmod(join(part, 'package', BINARY), 0o755);
      await rename(join(part, 'package'), dirname(downloaded));
    } finally {
      await rm(part, { recursive: true, force: true });
    }

    for (const entry of await readdir(folder))
      if (entry !== COPILOT_SERVER.version)
        await rm(join(folder, entry), { recursive: true, force: true });
  };

  const install = () => {
    if (binary()) return Promise.resolve();

    if (!integrity)
      return Promise.reject(new Error('GitHub has no Copilot language server for this computer.'));

    installing ??= mkdir(folder, { recursive: true })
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
    if (installing)
      throw new WorkflowControlError('unavailable', 'Wait for the download to finish.');

    failed = undefined;
    await rm(folder, { recursive: true, force: true });
  };

  return { binary, status, install, remove };
};

export type CopilotServer = ReturnType<typeof createCopilotServer>;
