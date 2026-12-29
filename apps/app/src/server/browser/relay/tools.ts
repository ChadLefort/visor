import type { Context } from '@earendil-works/chord/context';
import type { ToolExecutionApi, ToolExecutionResult } from '@earendil-works/pi-durable';

import { PaneMissing } from '~/server/browser/desktop';
import { listedDevices } from '~/server/browser/device-tools';
import type { DeviceScope } from '~/server/browser/device-tools';
import { output, safeUrl, saveScreenshot } from '~/server/browser/page';
import { pageScreen } from '~/server/devices/screens';
import type { Confinement } from '~/server/files/confinement';
import { readImageDimensions } from '~/server/images/dimensions';
import {
  chatSizedImage,
  decodable,
  imageResult,
  sizedScreenshot,
} from '~/server/images/screenshot';
import { PaneRefusedError } from '~/server/link/pane';
import { textOutput } from '~/server/tools/text-output';

import type { PageOperation, PageRequest, PaneRelay } from './client';
import { agentMessage } from './refusal-messages';

export const told = (relay: PaneRelay, operation: PageOperation | 'open') => (error: unknown) => {
  if (error instanceof PaneRefusedError) {
    throw new Error(agentMessage(error.refusal, relay.host.name, operation), { cause: error });
  }

  throw error;
};

export const credentialsRefused = (relay: PaneRelay) =>
  new Error(
    `This chat's browser is the pane on ${relay.host.name}, and Visor never fills credentials on another computer. Close that pane, or ask the owner to sign in there.`,
  );

export const relayedList = async (scope: DeviceScope, relay: PaneRelay, signal?: AbortSignal) => {
  const { pages } = await relay.run('list', {}, signal).catch((error: unknown) => {
    if (error instanceof PaneMissing) return { pages: [] };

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

export const relayedNewest = async (relay: PaneRelay, signal?: AbortSignal) => {
  const { pages } = await relay.run('list', {}, signal).catch(told(relay, 'list'));
  const newest = pages.at(-1);

  if (!newest) throw new Error('No page is open yet. Open one with the open action.');

  return newest.screen;
};

type TextOperation = 'navigate' | 'snapshot' | 'click' | 'type' | 'hover' | 'choose' | 'press';

export const relayedText = async <O extends TextOperation>(
  relay: PaneRelay,
  operation: O,
  body: PageRequest<NoInfer<O>>,
  signal?: AbortSignal,
) => {
  const { text } = await relay.run(operation, body, signal).catch(told(relay, operation));

  return textOutput(text);
};

export const noted = (
  result: ToolExecutionResult,
  note: string | undefined,
): ToolExecutionResult =>
  note && !result.isError
    ? { ...result, output: [{ type: 'text', text: note }, ...(result.output ?? [])] }
    : result;

const shownImage = async (image: string, mimeType: string, source: string) => {
  if (mimeType !== 'image/jpeg') return (await sizedScreenshot(image, source)).result;

  const size = readImageDimensions(image);

  const prepared =
    size && decodable(size)
      ? await chatSizedImage(Buffer.from(image, 'base64'), mimeType)
      : undefined;

  return prepared
    ? imageResult(prepared)
    : { isError: true, ...textOutput(`${source} sent an image that can't be shown.`) };
};

type Shot = {
  confinement: Confinement;
  screen: string;
  node?: string;
  detail?: boolean;
  path?: string;
  api: ToolExecutionApi;
  context: Context;
};

export const relayedScreenshot = async (
  relay: PaneRelay,
  { confinement, screen, node, detail, path, api, context }: Shot,
) => {
  const { image, mimeType, note } = await relay
    .run('screenshot', { screen, node, detail }, context.abortSignal)
    .catch(told(relay, 'screenshot'));

  const shown = await shownImage(image, mimeType, `The pane on ${relay.host.name}`);
  const result = noted(shown, note);

  if (!path || result.isError) return result;

  const saved = await saveScreenshot(path, image, api, context, confinement);

  return {
    ...result,
    output: [
      {
        type: 'text' as const,
        text: `Saved the screenshot to ${saved}${mimeType === 'image/jpeg' ? ' as a JPEG' : ''}. It's the size shown, not full size, since the pane is on ${relay.host.name}.`,
      },
      ...(result.output ?? []),
    ],
  };
};
