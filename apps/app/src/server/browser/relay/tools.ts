import type { Context } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';

import { listedDevices } from '@/server/browser/device-tools';
import { output, safeUrl, saveScreenshot, type Scope } from '@/server/browser/page';
import { BrowserRefusal } from '@/server/browser/refusal';
import { pageScreen } from '@/server/devices/screens';
import {
  chatSizedImage,
  decodable,
  imageResult,
  jpegSize,
  sizedScreenshot,
} from '@/server/images/screenshot';
import { PaneRefusedError } from '@/server/link/pane';
import { textOutput } from '@/server/tools/text-output';

import type { PageOperation, PageRequest, PaneRelay } from './client';
import { agentMessage } from './refusal-messages';

export const told = (relay: PaneRelay, operation: PageOperation | 'open') => (error: unknown) => {
  if (error instanceof PaneRefusedError)
    throw new Error(agentMessage(error.refusal, relay.host.name, operation), { cause: error });

  throw error;
};

/** Credentials stay on this computer, so a chat whose pane is on another one fills none. */
export const credentialsRefused = (relay: PaneRelay) =>
  new Error(
    `This chat's browser is the pane on ${relay.host.name}, and Visor never fills credentials on another computer. Close that pane, or ask the owner to sign in there.`,
  );

/** The chat's pages on the pane's computer, and this machine's devices. */
export const relayedList = async (scope: Scope, relay: PaneRelay, signal?: AbortSignal) => {
  const { pages } = await relay.run('list', {}, signal).catch((error: unknown) => {
    if (error instanceof BrowserRefusal && error.refusal.code === 'pane-missing')
      return { pages: [] };

    return told(relay, 'list')(error);
  });

  return output(scope.privateValues, [
    ...pages.map((page) => ({
      screen: pageScreen(page.screen),
      kind: 'page',
      url: safeUrl(page.url),
    })),
    ...(await listedDevices(scope)),
  ]);
};

type TextOperation = 'navigate' | 'snapshot' | 'click' | 'type';

/** A page operation on the pane's computer that answers with text for the agent. */
export const relayedText = async <O extends TextOperation>(
  relay: PaneRelay,
  operation: O,
  body: PageRequest<NoInfer<O>>,
  signal?: AbortSignal,
) => {
  const { text } = await relay.run(operation, body, signal).catch(told(relay, operation));

  return textOutput(text);
};

// A JPEG, which the other computer's shrinker can fall back to, gets the PNG's size bound.
const shownImage = async (image: string, mimeType: string, source: string) => {
  if (mimeType !== 'image/jpeg') return (await sizedScreenshot(image, source)).result;

  const bytes = Buffer.from(image, 'base64');
  const size = jpegSize(bytes);
  const prepared = size && decodable(size) ? await chatSizedImage(bytes, mimeType) : undefined;

  return prepared
    ? imageResult(prepared)
    : { isError: true, ...textOutput(`${source} sent an image that can't be shown.`) };
};

type Shot = {
  scope: Scope;
  screen: string;
  path?: string;
  api: ToolExecutionApi;
  context: Context;
};

/** A page's screenshot from the pane's computer, saved here at the size it came when asked. */
export const relayedScreenshot = async (
  relay: PaneRelay,
  { scope, screen, path, api, context }: Shot,
) => {
  const { image, mimeType } = await relay
    .run('screenshot', { screen }, context.abortSignal)
    .catch(told(relay, 'screenshot'));

  const result = await shownImage(image, mimeType, `The pane on ${relay.host.name}`);

  if (!path || result.isError) return result;

  const saved = await saveScreenshot(path, image, api, context, scope.rules);

  return {
    ...result,
    output: [
      {
        type: 'text' as const,
        text: `Saved the screenshot to ${saved}. It's the size shown, not full size, since the pane is on ${relay.host.name}.`,
      },
      ...(result.output ?? []),
    ],
  };
};
