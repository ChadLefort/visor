import type { Context } from '@earendil-works/chord/context';
import type { ToolExecutionApi, ToolExecutionResult } from '@earendil-works/pi-durable';
import * as z from 'zod';

import { listedDevices } from '@/server/browser/device-tools';
import { output, pageOf, safeUrl, saveScreenshot, type Scope, webUrl } from '@/server/browser/page';
import { BrowserRefusal } from '@/server/browser/refusal';
import { isDeviceScreen, pageScreen } from '@/server/devices/screens';
import { chatSizedImage, sizedScreenshot } from '@/server/images/screenshot';
import { PaneRefusedError } from '@/server/link/pane';
import { textOutput } from '@/server/tools/text-output';

import type { PageOperation, PaneRelay } from './client';
import { agentMessage } from './refusal-messages';

const told = (relay: PaneRelay, operation: PageOperation | 'open') => (error: unknown) => {
  if (error instanceof PaneRefusedError)
    throw new Error(agentMessage(error.refusal, relay.host.name, operation), { cause: error });

  throw error;
};

// Parsed again here, since the wrapper hands every tool's arguments on as they came.
const ArgsSchema = z.object({
  screen: z.string().optional(),
  url: z.string().optional(),
  node: z.string().optional(),
  text: z.string().optional(),
  path: z.string().optional(),
  interactive: z.boolean().optional(),
  within: z.string().optional(),
  changes: z.boolean().optional(),
});

type Args = z.infer<typeof ArgsSchema>;

const required = (value: string | undefined, message: string) => {
  if (value === undefined) throw new Error(message);

  return value;
};

const screenOf = (args: Args) => pageOf(required(args.screen, 'Name a screen from screen_list.'));

const nodeOf = (args: Args) =>
  required(args.node, 'A browser page takes a node from screen_snapshot.');

const relayedList = async (scope: Scope, relay: PaneRelay, signal?: AbortSignal) => {
  const { pages } = await relay
    .run('list', { conversation: relay.conversation }, signal)
    .catch((error: unknown) => {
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

type Call = {
  args: Args;
  scope: Scope;
  relay: PaneRelay;
  api: ToolExecutionApi;
  context: Context;
};

// A JPEG, which the other computer's shrinker can fall back to, skips the PNG checks.
const shownImage = async (image: string, mimeType: string, source: string) => {
  if (mimeType !== 'image/jpeg') return (await sizedScreenshot(image, source)).result;

  const prepared = await chatSizedImage(Buffer.from(image, 'base64'), mimeType);

  return prepared
    ? { output: [{ type: 'image' as const, mimeType: prepared.mimeType, data: prepared.data }] }
    : { isError: true, ...textOutput(`${source} sent an image that can't be shown.`) };
};

const relayedScreenshot = async ({ args, scope, relay, api, context }: Call) => {
  const { image, mimeType } = await relay
    .run(
      'screenshot',
      { conversation: relay.conversation, screen: screenOf(args) },
      context.abortSignal,
    )
    .catch(told(relay, 'screenshot'));

  const result = await shownImage(image, mimeType, `The pane on ${relay.host.name}`);

  if (!args.path || result.isError) return result;

  const saved = await saveScreenshot(args.path, image, api, context, scope.rules);

  return {
    ...result,
    output: [
      {
        type: 'text' as const,
        text: `Saved the screenshot to ${saved}, at the size shown, since the pane is on ${relay.host.name}.`,
      },
      ...(result.output ?? []),
    ],
  };
};

const addressOf = ({ args, scope }: Call) =>
  webUrl(required(args.url, 'Give an address to open.'), {
    sandboxed: scope.config.sandboxed,
    relayed: true,
  }).href;

const relayedNavigate = (call: Call) =>
  call.relay
    .run(
      'navigate',
      { conversation: call.relay.conversation, screen: screenOf(call.args), url: addressOf(call) },
      call.context.abortSignal,
    )
    .catch(told(call.relay, 'navigate'));

const relayedSnapshot = ({ args, relay, context }: Call) =>
  relay
    .run(
      'snapshot',
      {
        conversation: relay.conversation,
        screen: screenOf(args),
        interactive: args.interactive,
        within: args.within,
        changes: args.changes,
      },
      context.abortSignal,
    )
    .catch(told(relay, 'snapshot'));

const relayedClick = ({ args, relay, context }: Call) =>
  relay
    .run(
      'click',
      { conversation: relay.conversation, screen: screenOf(args), node: nodeOf(args) },
      context.abortSignal,
    )
    .catch(told(relay, 'click'));

const relayedType = ({ args, relay, context }: Call) =>
  relay
    .run(
      'type',
      {
        conversation: relay.conversation,
        screen: screenOf(args),
        node: nodeOf(args),
        text: required(args.text, 'Give the text to type.'),
      },
      context.abortSignal,
    )
    .catch(told(relay, 'type'));

const relayedOpen = async (call: Call) => {
  const url = addressOf(call);
  const page = await call.relay.open(url, call.context.abortSignal).catch(told(call.relay, 'open'));

  return output(call.scope.privateValues, {
    screen: pageScreen(page),
    url: safeUrl(url),
    status: 'opened owned isolated page; take a fresh snapshot after navigation',
  });
};

const TEXT_TOOLS = {
  screen_navigate: relayedNavigate,
  screen_snapshot: relayedSnapshot,
  screen_click: relayedClick,
  screen_type: relayedType,
} as const;

const isTextTool = (name: string): name is keyof typeof TEXT_TOOLS =>
  Object.hasOwn(TEXT_TOOLS, name);

/**
 * A screen tool for a chat whose browser is a pane on another computer. Pages go to that
 * computer; devices are this machine's, and run here with every other tool.
 */
export const relayedTool = async (
  name: string,
  rawArgs: unknown,
  { scope, relay, api, context }: Omit<Call, 'args'>,
  local: () => Promise<ToolExecutionResult>,
): Promise<ToolExecutionResult> => {
  const args = ArgsSchema.parse(rawArgs);
  const call = { args, scope, relay, api, context };

  if (name === 'screen_fill_credential' || name === 'screen_fill_login')
    throw new Error(
      `This chat's browser is the pane on ${relay.host.name}, and credentials are never filled on another computer. Close that pane, or ask the owner to sign in there.`,
    );

  if (args.screen !== undefined && isDeviceScreen(args.screen)) return local();

  if (name === 'screen_list') return relayedList(scope, relay, context.abortSignal);

  if (name === 'screen_open') return relayedOpen(call);

  if (name === 'screen_screenshot') return relayedScreenshot(call);

  if (isTextTool(name)) return textOutput((await TEXT_TOOLS[name](call)).text);

  return local();
};
