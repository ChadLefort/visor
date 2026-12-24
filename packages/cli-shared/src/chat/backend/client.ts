import { openInBrowser } from '@visor/cli-shared/process/shell';
import { IMAGE_REFS_HEADERS } from '@visor/shared/images/attachments';
import { isAppPage } from '@visor/shared/navigation/app-page';
import { ErrorSchema, RequestError } from '@visor/shared/responses';
import { followStream } from '@visor/shared/streams/follow-stream.node';
import type { StreamHandlers } from '@visor/shared/streams/follow-stream.node';
import { webUrl } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { openSession } from './session';
import type { Session, SignIn } from './session';

type Input = {
  method?: 'GET' | 'POST' | 'PUT';
  body?: string | Blob;
  headers?: Record<string, string>;
};

type RequestOptions = Input & { signal?: AbortSignal };

const failure = async (response: Response) => {
  const answer = ErrorSchema.safeParse(await response.json().catch(() => null)).data;
  const message = answer?.error ?? `Visor answered ${response.status}. Try again.`;
  const options = { cause: response.status };

  return answer?.code
    ? new RequestError(answer.code, message, options)
    : new Error(message, options);
};

const openTarget = async (
  target: string,
  address: (page: string) => Promise<string>,
  openUrl: typeof openInBrowser,
) => {
  const url = isAppPage(target) ? await address(target) : webUrl(target)?.href;

  if (!url) throw new Error("This isn't a web link, so it stays closed.");

  if (!(await openUrl(url))) throw new Error(`No browser opened. The link is ${url}`);
};

export const readAnswer = <T>(schema: z.core.$ZodType<T>, value: unknown) => {
  const answer = z.safeParse(schema, value);

  if (!answer.success) throw new Error('Visor sent something this terminal cannot read.');

  return answer.data;
};

export const createChatBackend = (signIn: SignIn, openUrl = openInBrowser) => {
  let session: Promise<Session> | undefined;

  const forget = (used: Promise<Session>) => {
    if (session === used) session = undefined;
  };

  const address = async (page: string) => {
    const used = (session ??= openSession(signIn));

    try {
      return `${(await used).origin}${page}`;
    } catch (error) {
      forget(used);

      throw error;
    }
  };

  const attempt = async (path: string, { signal, ...input }: RequestOptions, last: boolean) => {
    const used = (session ??= openSession(signIn));

    try {
      const { origin, cookie } = await used;

      const response = await fetch(`${origin}${path}`, {
        ...input,
        signal,
        redirect: 'error',
        // oxlint-disable-next-line visor/comments -- Bun gives up on an answer after five minutes
        // A message that starts its chat's VM again can take longer.
        timeout: false,
        headers: { ...input.headers, Origin: origin, Cookie: cookie },
      });

      if (response.status !== 401 || last) return response;

      await response.body?.cancel();
      forget(used);

      return undefined;
    } catch (error) {
      if (!signal?.aborted) forget(used);

      throw error;
    }
  };

  const open = async (path: string, options: RequestOptions = {}) => {
    const response = (await attempt(path, options, false)) ?? (await attempt(path, options, true));

    if (!response?.ok) throw response ? await failure(response) : new Error('Sign in again.');

    return response;
  };

  const read = async <T>(path: string, schema: z.core.$ZodType<T>, options?: RequestOptions) =>
    readAnswer(schema, await (await open(path, options)).json().catch(() => null));

  const send =
    (method: 'POST' | 'PUT') =>
    <T>(path: string, body: object, schema: z.core.$ZodType<T>, signal?: AbortSignal) =>
      read(path, schema, {
        signal,
        method,
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' },
      });

  return {
    get: <T>(path: string, schema: z.core.$ZodType<T>, signal?: AbortSignal) =>
      read(path, schema, { signal, headers: IMAGE_REFS_HEADERS }),
    bytes: async (path: string) => (await open(path)).bytes(),
    post: send('POST'),
    put: send('PUT'),
    upload: <T>(path: string, body: Blob, schema: z.core.$ZodType<T>) =>
      read(path, schema, { method: 'POST', body }),
    address,
    browse: (target: string) => openTarget(target, address, openUrl),
    follow: (path: string, handlers: StreamHandlers) =>
      followStream(
        (signal) =>
          open(path, { signal, headers: { Accept: 'text/event-stream', ...handlers.headers } }),
        handlers,
      ),
  };
};

export type ChatBackend = ReturnType<typeof createChatBackend>;
