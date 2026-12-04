import { lazyStream } from '@earendil-works/pi-ai';
import type { Api, Context, Model, Models } from '@earendil-works/pi-ai';
import type { ToolName } from '@visor/shared/tools/tool-catalog';

// oxlint-disable-next-line visor/comments
// Pi Durable declares tools in the transcript's system messages rather than in the request's list.
const offersTool = ({ messages, tools }: Context, toolName: ToolName) =>
  tools?.some(({ name }) => name === toolName) ||
  messages.some(
    (message) =>
      message.role === 'system' && message.toolsAdded?.some(({ name }) => name === toolName),
  );

const withoutTool = (request: Context, toolName: ToolName): Context => ({
  ...request,
  ...(request.tools ? { tools: request.tools.filter(({ name }) => name !== toolName) } : {}),
  messages: request.messages.map((message) =>
    message.role === 'system' && message.toolsAdded
      ? {
          ...message,
          toolsAdded: message.toolsAdded.filter(({ name }) => name !== toolName),
        }
      : message,
  ),
});

export const gateModelTool = (
  models: Models,
  toolName: ToolName,
  allowed: (model: Model<Api>) => boolean | Promise<boolean>,
): Models =>
  new Proxy(models, {
    get: (target, property): unknown => {
      if (property !== 'streamSimple') return Reflect.get(target, property) as unknown;

      const streamSimple: Models['streamSimple'] = (model, request, options) => {
        if (!offersTool(request, toolName)) return target.streamSimple(model, request, options);

        const decision = allowed(model);

        if (typeof decision === 'boolean') {
          return target.streamSimple(
            model,
            decision ? request : withoutTool(request, toolName),
            options,
          );
        }

        return lazyStream(model, async () =>
          target.streamSimple(
            model,
            (await decision) ? request : withoutTool(request, toolName),
            options,
          ),
        );
      };

      return streamSimple;
    },
  });
