import type { Context } from '@earendil-works/chord/context';
import { defineDoc } from '@earendil-works/pi-durable';
import type { ConversationId, ToolExecutionApi } from '@earendil-works/pi-durable';
import { parseOrThrow } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { readOwner } from '~/server/workflow/documents';

import { browserDebuggerUrl, connect, endpointUrl, metadata, parseReply } from './cdp';
import type { Cdp } from './cdp';

/** No `contextId` means the pages sit in Chrome's own profile, where sign-ins persist. */
type ChromeContext = { endpoint: string; contextId?: string; pageIds: string[] };

const ChromeContextDoc = defineDoc<{ context?: ChromeContext }>({
  kind: 'sdlc.browser-context',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({}),
});

const IdSchema = z.string().check(z.regex(/^[a-zA-Z0-9_-]{1,200}$/));

const id = (value: unknown) =>
  parseOrThrow(IdSchema, value, () => new Error('Invalid Chrome context or target identifier.'));

const VersionSchema = z.object({
  webSocketDebuggerUrl: z.catch(z.optional(z.string()), undefined),
});

const ContextListSchema = z.object({
  browserContextIds: z.catch(z.optional(z.array(z.unknown())), undefined),
});

const CreatedContextSchema = z.object({ browserContextId: z.optional(z.unknown()) });

const CreatedTargetSchema = z.object({ targetId: z.optional(z.unknown()) });

const signal = (context: Context) => context.abortSignal ?? AbortSignal.timeout(10_000);

const browser = async (endpoint: string | undefined, context: Context) => {
  if (!endpoint) throw new Error('Configure the local Chrome endpoint before opening a page.');

  const url = endpointUrl(endpoint);

  const version = parseReply(
    VersionSchema,
    await metadata(url, signal(context), { path: '/json/version' }),
  );

  if (version.webSocketDebuggerUrl === undefined) {
    throw new Error('Chrome browser debugger URL is missing.');
  }

  return {
    endpoint: url.origin,
    cdp: await connect(browserDebuggerUrl(version.webSocketDebuggerUrl, url).url, signal(context)),
  };
};

const contexts = async (cdp: Cdp) => {
  const result = parseReply(ContextListSchema, await cdp.send('Target.getBrowserContexts'));

  if (!result.browserContextIds) throw new Error('Invalid Chrome context list.');

  return result.browserContextIds.map(id);
};

// A chat that moved into or out of a project can't reach the pages its old place left.
export const chromePages = async (api: ToolExecutionApi, context: Context, shared: boolean) => {
  const owner = await readOwner(api, api.conversationId, context);
  const place = (await api.snapshot(ChromeContextDoc, owner, context))?.context;

  return new Set(place && !place.contextId === shared ? place.pageIds : []);
};

// Closes a place's pages in Chrome's own profile, or its whole private context. A context or page
// Chrome already dropped counts as closed.
const release = async (cdp: Cdp, place: ChromeContext, pageIds = place.pageIds) => {
  if (!place.contextId) {
    await Promise.all(
      pageIds.map((targetId) =>
        cdp
          .send('Target.closeTarget', { targetId })
          .catch(
            () =>
              /* Chrome may already have closed a target during navigation or teardown. */ undefined,
          ),
      ),
    );

    return;
  }

  if ((await contexts(cdp)).includes(place.contextId)) {
    await cdp.send('Target.disposeBrowserContext', { browserContextId: place.contextId });
  }
};

// A shared page opens in Chrome's own profile, so a general chat keeps the owner's sign-ins.
const placeFor = async (
  cdp: Cdp,
  endpoint: string,
  current: ChromeContext | undefined,
  shared: boolean,
): Promise<ChromeContext> => {
  if (shared) {
    return current?.endpoint === endpoint && !current.contextId
      ? current
      : { endpoint, pageIds: [] };
  }

  if (
    current?.endpoint === endpoint &&
    current.contextId &&
    (await contexts(cdp)).includes(current.contextId)
  ) {
    return current;
  }

  const created = parseReply(
    CreatedContextSchema,
    await cdp.send('Target.createBrowserContext', { disposeOnDetach: false }),
  );

  return { endpoint, contextId: id(created.browserContextId), pageIds: [] };
};

const samePlace = (place: ChromeContext, other: ChromeContext | undefined) =>
  place.endpoint === other?.endpoint && place.contextId === other.contextId;

// Records the place to open in, unless an open running beside this one, like a background
// subagent's, recorded one of the same kind first. Returns the place and the one left behind.
const settlePlace = (
  api: ToolExecutionApi,
  owner: ConversationId,
  previous: ChromeContext | undefined,
  found: ChromeContext,
  context: Context,
) =>
  api.commit(async (tx) => {
    const doc = await tx.doc(ChromeContextDoc, owner);
    const recorded = doc.context && { ...doc.context, pageIds: [...doc.context.pageIds] };

    if (
      recorded?.endpoint === found.endpoint &&
      !recorded.contextId === !found.contextId &&
      (samePlace(recorded, found) || !samePlace(recorded, previous))
    ) {
      return { place: recorded, left: samePlace(recorded, found) ? undefined : found };
    }

    doc.context = found;

    return { place: found, left: recorded };
  }, context);

// Opens a page in the item's private Chrome context, starting a new context when Chrome lost it,
// or with `shared` in Chrome's own profile.
export const openChromePage = async (
  api: ToolExecutionApi,
  endpoint: string | undefined,
  url: string,
  context: Context,
  shared = false,
) => {
  const owner = await readOwner(api, api.conversationId, context);
  const connection = await browser(endpoint, context);

  try {
    const previous = (await api.snapshot(ChromeContextDoc, owner, context))?.context;
    const found = await placeFor(connection.cdp, connection.endpoint, previous, shared);
    const { place, left } = await settlePlace(api, owner, previous, found, context);

    // A chat that moved into or out of a project, or lost a race to start its place, closes the other.
    if (left?.endpoint === connection.endpoint) await release(connection.cdp, left);

    const page = parseReply(
      CreatedTargetSchema,
      await connection.cdp.send('Target.createTarget', {
        url,
        ...(place.contextId ? { browserContextId: place.contextId } : {}),
        background: true,
      }),
    );

    const pageId = id(page.targetId);

    // Only the newest 32 are kept, added to the list as it is now so a concurrent open's page stays.
    const dropped = await api.commit(async (tx) => {
      const doc = await tx.doc(ChromeContextDoc, owner);
      const current = doc.context && samePlace(doc.context, place) ? doc.context : place;
      const pageIds = [...current.pageIds, pageId];

      doc.context = { ...current, pageIds: pageIds.slice(-32) };

      return pageIds.slice(0, -32);
    }, context);

    // In Chrome's own profile the older ones close rather than linger.
    if (!place.contextId) await release(connection.cdp, place, dropped);

    return pageId;
  } finally {
    connection.cdp.close();
  }
};

// Closes the item's private Chrome context, or just its pages in Chrome's own profile, in the
// Chrome that holds them. The record stays when they can't be closed.
export const disposeChromeContext = async (
  api: Pick<ToolExecutionApi, 'snapshot' | 'commit'>,
  owner: ConversationId,
  context: Context,
) => {
  const current = (await api.snapshot(ChromeContextDoc, owner, context))?.context;

  if (!current) return;

  const connection = await browser(current.endpoint, context);

  try {
    await release(connection.cdp, current);
  } finally {
    connection.cdp.close();
  }

  await api.commit(async (tx) => {
    delete (await tx.doc(ChromeContextDoc, owner)).context;
  }, context);
};
