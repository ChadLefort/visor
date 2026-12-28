import { EDITOR_API_PATHS, EDITOR_API_ROOT } from '@visor/shared/code/paths';
import { RequestError } from '@visor/shared/responses';
import { fileUrisHere, fileUrisInVm, pathInVm } from '@visor/shared/vms/in-vm';
import * as z from 'zod/mini';

import { parseBody, securityHeaders } from '~/lib/http/response.server';

import { textOf } from './answers';
import type { VmFiles } from './files';
import type { Guest, GuestRequest } from './guest';
import { asShownHere, eventsShownHere } from './shown-here';
import type { Here } from './shown-here';

// oxlint-disable-next-line visor/comments -- anything else could run in the browser as a page of this instance
const PASSED = [
  'application/json',
  'text/event-stream',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
] as const;

const passedType = (header: string | null) => {
  const named = /^([^;,\s]+)(?:;\s*charset=utf-8)?$/i.exec(header ?? '')?.[1]?.toLowerCase();

  return PASSED.find((type) => type === named);
};

const SENT = ['accept', 'content-type', 'last-event-id'];

const LSP = `${EDITOR_API_ROOT}/lsp/`;

const TICKETS = '/api/tickets/';

export const ticketIn = (pathname: string) =>
  pathname.startsWith(TICKETS) ? pathname.slice(TICKETS.length).split('/')[0] : undefined;

const directoriesThere = (body: unknown) =>
  JSON.stringify(body, (name, value: unknown) =>
    name === 'folder' && typeof value === 'string' ? pathInVm(value) : value,
  );

const MessageSchema = z.looseObject({ content: z.string() });

const NOTHING_SENT = async () => {};

type Body = { body?: string | Uint8Array<ArrayBuffer>; sent: () => Promise<void> };

const bodyThere = async (
  guest: Guest,
  request: Request,
  { pathname, files, side }: { pathname: string; files: VmFiles } & Pick<Here, 'side'>,
): Promise<Body> => {
  if (!request.body) return { sent: NOTHING_SENT };

  const bytes = new Uint8Array(await request.arrayBuffer());

  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return { body: bytes, sent: NOTHING_SENT };
  }

  const said = side.outside.there(parseBody(bytes));
  const key = ticketIn(pathname);
  const message = key === undefined ? undefined : MessageSchema.safeParse(said).data;

  if (key !== undefined && message) {
    const { content, sent } = await files.there(guest, key, message.content);

    return { body: directoriesThere({ ...message, content }), sent };
  }

  const json = directoriesThere(said);

  return { body: pathname.startsWith(LSP) ? fileUrisInVm(json) : json, sent: NOTHING_SENT };
};

const askedThere = (request: Request, body: Body['body']): [path: string, init: GuestRequest] => {
  const { pathname, searchParams } = new URL(request.url);
  const folder = searchParams.get('folder');

  if (folder) searchParams.set('folder', pathInVm(folder));

  return [
    searchParams.size ? `${pathname}?${searchParams}` : pathname,
    {
      method: request.method,
      headers: Object.fromEntries(
        SENT.flatMap((name) => {
          const value = request.headers.get(name);

          return value ? [[name, value]] : [];
        }),
      ),
      ...(body === undefined ? {} : { body }),
      signal: request.signal,
    },
  ];
};

export const passToVm = async (
  guest: Guest,
  request: Request,
  { files, ...here }: Here & { files: VmFiles },
) => {
  const { pathname } = new URL(request.url);

  // oxlint-disable-next-line visor/comments -- an app on this computer would open this computer's copy, which has the same path
  if (pathname === `${EDITOR_API_ROOT}${EDITOR_API_PATHS.editorTarget}`) {
    throw new RequestError('invalid-request', 'That file is in a VM. Open it in Visor instead.');
  }

  const { body: said, sent } = await bodyThere(guest, request, {
    pathname,
    files,
    side: here.side,
  });

  const response = await guest.request(...askedThere(request, said));

  if (response.ok) await sent();

  const type = passedType(response.headers.get('content-type'));

  if (response.body && !type) {
    throw new RequestError('unavailable', 'That isn’t shown from a VM yet.');
  }

  const shown = (json: string) =>
    pathname.startsWith(LSP) ? fileUrisHere(json) : asShownHere(json, here);

  const body =
    type === 'application/json'
      ? shown(await textOf(response.body))
      : type === 'text/event-stream' && response.body
        ? eventsShownHere(response.body, shown)
        : response.body;

  return new Response(body, {
    status: response.status,
    headers: {
      ...securityHeaders(),
      ...(type ? { 'Content-Type': type } : {}),
      'Cache-Control': 'no-store',
    },
  });
};
