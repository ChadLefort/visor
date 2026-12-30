import { rename, rm } from 'node:fs/promises';

import { readBounded } from '../bounded-body';
import { saveHashed } from '../files/save-hashed.node';
import { wholePercents } from '../files/whole-percents';
import { releaseDownload } from '../site';

const PUBLISHED = /^(?:# ([^\n]*)\n)?([0-9a-f]{64}) [ *]([^\n]+)\n?$/;

const CHECKSUM_BYTES = 4096;

export class MissingReleaseFileError extends Error {}

type Source = { download: typeof fetch; timeoutMs: number; signal?: AbortSignal };

const read = async (url: string, { download, timeoutMs, signal }: Source) => {
  const limit = AbortSignal.timeout(timeoutMs);

  const response = await download(url, {
    signal: signal ? AbortSignal.any([signal, limit]) : limit,
  }).catch((error: unknown) => {
    signal?.throwIfAborted();

    throw new Error('GitHub didn’t answer. Check your connection and try again.', { cause: error });
  });

  if (response.status === 404) throw new MissingReleaseFileError(`GitHub has no ${url}.`);

  if (!response.ok) throw new Error(`GitHub answered ${response.status}. Try again later.`);

  return response;
};

export type ReleaseFile = { url: string; sha256: string; note: string };

export const findReleaseFile = async (
  version: string,
  name: string,
  source: Source,
): Promise<ReleaseFile> => {
  const url = `${releaseDownload(version)}/${name}`;
  const { body } = await read(`${url}.sha256`, source);
  const checksum = new TextDecoder().decode(await readBounded(body, { limit: CHECKSUM_BYTES }));
  const [, note = '', sha256, named] = PUBLISHED.exec(checksum) ?? [];

  if (!sha256 || named !== name) throw new Error(`The checksum of ${name} couldn’t be read.`);

  return { url, sha256, note };
};

export const saveReleaseFile = async (
  { url, sha256 }: Pick<ReleaseFile, 'url' | 'sha256'>,
  path: string,
  { onPercent = () => {}, ...source }: Source & { onPercent?: (percent: number) => void },
) => {
  const part = `${path}.part`;

  try {
    const response = await read(url, source);
    const size = Number(response.headers.get('content-length'));

    const saved = await saveHashed(response, part, wholePercents(size, onPercent)).catch(
      (error: unknown) => {
        source.signal?.throwIfAborted();

        throw new Error('the connection was lost. Try again.', { cause: error });
      },
    );

    if (saved !== sha256) throw new Error('it didn’t match its published checksum. Try again.');

    await rename(part, path);
  } finally {
    await rm(part, { force: true }).catch(() => {});
  }
};
