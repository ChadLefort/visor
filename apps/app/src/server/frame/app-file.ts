import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { BoundedBodyError, pumpBounded } from '@visor/shared/bounded-body';
import { FRAME_APK_MAX_BYTES, FRAME_APP_PACKAGE, type FrameApp } from '@visor/shared/frame-update';
import { RequestError } from '@visor/shared/responses';

import { BODY_TIMEOUT, bodyDeadline } from '~/lib/http/response.server';

import { ApkError, apkFile, readApk } from './apk';

const logger = getLogger(['visor', 'frame']);

const APK = 'frame.apk';

const sha256Of = async (path: string) => {
  const hasher = new Bun.CryptoHasher('sha256');

  for await (const chunk of Bun.file(path).stream()) hasher.update(chunk);

  return hasher.digest('hex');
};

/** What Visor sends frames, read from the file itself: refused unless it's the frame's app. */
const factsOf = async (path: string, sha256: string, size: number, at: Date): Promise<FrameApp> => {
  const facts = await readApk(apkFile(path));

  if (facts.package !== FRAME_APP_PACKAGE)
    throw new ApkError(`That APK is ${facts.package}, not the frame’s app, ${FRAME_APP_PACKAGE}.`);

  return {
    versionCode: facts.versionCode,
    versionName: (facts.versionName ?? String(facts.versionCode)).slice(0, 40),
    size,
    sha256,
    signer: facts.signer,
    uploadedAt: at.toISOString(),
  };
};

/**
 * The frame app's APK that Visor holds to send to frames, one file in the profile's `frame-app`
 * folder that the next one replaces. Its version and signer are read from the file whenever it
 * changes, so nothing beside it can disagree with it.
 *
 * `save` takes any stream of an APK's bytes: the owner's upload today, and a release's APK fetched
 * from GitHub could go through it the same way once there is a public release.
 */
export const createFrameAppFile = (folder: string) => {
  const path = join(folder, APK);
  let known: { key: string; app: FrameApp } | undefined;

  const held = async (): Promise<FrameApp | undefined> => {
    const info = await stat(path).catch(() => undefined);

    if (!info) return undefined;

    const key = `${info.size}:${info.mtimeMs}`;

    if (known?.key === key) return known.app;

    try {
      const app = await factsOf(path, await sha256Of(path), info.size, info.mtime);

      known = { key, app };

      return app;
    } catch (error) {
      logger.warning('The frame app Visor holds can’t be read: {error}', { error: String(error) });

      return undefined;
    }
  };

  return {
    path,
    held,
    /**
     * Streams an APK to disk beside the held one, up to `FRAME_APK_MAX_BYTES`, then puts it in its
     * place only if it's the frame's app and whoever sent it is still `authorized`. A refused or
     * broken upload leaves the held one as it was.
     */
    save: async (
      body: ReadableStream<Uint8Array> | null,
      signal?: AbortSignal,
      authorized: () => Promise<boolean> = async () => true,
    ) => {
      await mkdir(folder, { recursive: true, mode: 0o700 });

      const part = join(folder, `${APK}.${randomUUID()}.part`);
      const sink = Bun.file(part).writer();
      const hasher = new Bun.CryptoHasher('sha256');

      try {
        const size = await pumpBounded(
          body,
          {
            limit: FRAME_APK_MAX_BYTES,
            deadline: bodyDeadline(FRAME_APK_MAX_BYTES),
            ...(signal ? { signal } : {}),
          },
          async (chunk) => {
            hasher.update(chunk);
            sink.write(chunk);
            await sink.flush();
          },
        );

        await sink.end();

        if (!size)
          throw new RequestError('invalid-request', 'Send the APK’s bytes as the request body.');

        const app = await factsOf(part, hasher.digest('hex'), size, new Date());

        // A sign-out while it arrived wins: the held APK stays.
        if (!(await authorized().catch(() => false)))
          throw new RequestError('authentication-required', 'Sign in before managing the frame.');

        await rename(part, path);
        known = undefined;

        return (await held()) ?? app;
      } catch (error) {
        await Promise.resolve(sink.end()).catch(() => {});
        await rm(part, { force: true });
        throw uploadError(error);
      }
    },
  };
};

const uploadError = (error: unknown) => {
  if (error instanceof ApkError) return new RequestError('invalid-request', error.message);

  if (error instanceof BoundedBodyError) {
    if (error.reason === 'timeout') return new RequestError('body-timeout', BODY_TIMEOUT);

    if (error.reason === 'too-large')
      return new RequestError('invalid-request', 'That file is larger than any frame app, 64 MB.');

    return new Error('Upload cancelled.');
  }

  return error;
};

export type FrameAppFile = ReturnType<typeof createFrameAppFile>;
