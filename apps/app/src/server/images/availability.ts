import { lazyStream } from '@earendil-works/pi-ai';
import type { Context, Models } from '@earendil-works/pi-ai';
import { IMAGE_LOGIN } from '@visor/shared/setup';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { createDiscoveryCredentials } from '~/server/models/discovery-storage';

type LoginList = Pick<ReturnType<typeof createDiscoveryCredentials>, 'list'>;

export const hasImageLogin = async (store: LoginList = createDiscoveryCredentials()) => {
  try {
    const logins = await store.list();

    return logins.some(({ providerId, type }) => providerId === IMAGE_LOGIN && type === 'oauth');
  } catch {
    // Unreadable credentials must not advertise image generation as available.

    return false;
  }
};

// Pi Durable declares tools in the transcript's system messages rather than in the request's list.
const offersImageTool = ({ messages, tools }: Context) =>
  tools?.some(({ name }) => name === TOOL_NAMES.generate_image) ||
  messages.some(
    (message) =>
      message.role === 'system' &&
      message.toolsAdded?.some(({ name }) => name === TOOL_NAMES.generate_image),
  );

const withoutImageTool = (request: Context): Context => ({
  ...request,
  ...(request.tools
    ? { tools: request.tools.filter(({ name }) => name !== TOOL_NAMES.generate_image) }
    : {}),
  messages: request.messages.map((message) =>
    message.role === 'system' && message.toolsAdded
      ? {
          ...message,
          toolsAdded: message.toolsAdded.filter(({ name }) => name !== TOOL_NAMES.generate_image),
        }
      : message,
  ),
});

// Sign-ins can change in Pi's terminal app while the backend runs.
export const gateImageTool = (models: Models, signedIn = hasImageLogin): Models =>
  new Proxy(models, {
    get: (target, property): unknown => {
      if (property !== 'streamSimple') return Reflect.get(target, property) as unknown;

      const streamSimple: Models['streamSimple'] = (model, request, options) => {
        if (!offersImageTool(request)) return target.streamSimple(model, request, options);

        return lazyStream(model, async () =>
          target.streamSimple(
            model,
            (await signedIn()) ? request : withoutImageTool(request),
            options,
          ),
        );
      };

      return streamSimple;
    },
  });
