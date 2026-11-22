import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { StringEnum } from '@earendil-works/pi-ai';
import { defineExtension, defineTool, section } from '@earendil-works/pi-durable';
import { arr, obj, opt, str } from '@earendil-works/pi-schema';
import { MAX_IMAGE_LENGTH } from '@visor/shared/images/attachments';
import { imageType } from '@visor/shared/images/local-images';
import { savedImageSentence } from '@visor/shared/images/saved-image';
import { TOOL_NAMES, toolRegistration } from '@visor/shared/tool-catalog';

import type { SandboxRule } from '@/server/sandbox/rules';
import { conversationEnvironment } from '@/server/sandbox/tools';

import { type ImageAuth, readImageAuth } from './auth';
import { hasImageLogin } from './availability';
import { requestImage } from './codex';
import { chatSizedImage } from './screenshot';
import type { Send } from './tokens';

const FORMATS = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' } as const;

type Format = keyof typeof FORMATS;

const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const FILE_EXTENSIONS: Record<Format, string> = { png: 'png', jpeg: 'jpg', webp: 'webp' };

export type ImageDependencies = {
  /** Where finished images are kept, one folder per conversation. */
  folder: string;
  /** What a sandboxed conversation may not read, since its images are read here in the server. */
  rules: readonly SandboxRule[];
  auth?: () => Promise<ImageAuth>;
  send?: Send;
};

// The chat keeps every image in its transcript, so what it shows is a copy small enough to carry.
// The file on disk stays the original.
const chatCopy = async (bytes: Buffer, mimeType: string) => {
  const data = bytes.toString('base64');

  if (data.length <= MAX_IMAGE_LENGTH) return { data, mimeType };

  return chatSizedImage(bytes, mimeType);
};

const DESCRIPTION =
  "Generate or edit a bitmap image with the owner's ChatGPT subscription, like a mockup. Each call uses up their image quota, so only call it when they ask for an image, one call per image, and never repeat a call that failed without asking. Say the size, text, transparency and style you want in the prompt. To edit or match existing images, pass their paths. The image shows in the chat and is saved to the path in the result: copy it into the project if it belongs there.";

const PARAMETERS = obj({
  prompt: str({
    minLength: 1,
    maxLength: 32_000,
    description: 'What to make: subject, composition, style, exact text and constraints.',
  }),
  format: opt(
    StringEnum(['png', 'jpeg', 'webp'] as const, {
      description: 'The file format. PNG unless there is a reason not to.',
    }),
  ),
  images: opt(
    arr(str({ minLength: 1, maxLength: 4096 }), {
      maxItems: 5,
      description: 'Paths of images to edit or use as a reference.',
    }),
  ),
});

type ToolApi = Parameters<Parameters<typeof defineTool>[0]['execute']>[1];

type Context = Parameters<Parameters<typeof defineTool>[0]['execute']>[2];

type InputOptions = { api: ToolApi; context: Context; rules: readonly SandboxRule[] };

const readInput = async (path: string, { api, context, rules }: InputOptions) => {
  const mimeType = imageType(path);

  if (!mimeType) throw new Error(`${path} isn't a PNG, JPEG, WebP or GIF image.`);

  const env = await conversationEnvironment({ api, context, rules });

  const file = await env.readBinaryFile(path, context);

  if (!file.ok) throw file.error;

  if (file.value.byteLength > MAX_INPUT_BYTES) throw new Error(`${path} is over 20 MB.`);

  return { mimeType, data: Buffer.from(file.value).toString('base64') };
};

const savedImageText = (path: string, revisedPrompt: string | undefined, shown: boolean) =>
  [
    `${savedImageSentence(path)} The owner already sees it above your reply, so don't embed it again.`,
    revisedPrompt && `ChatGPT revised the prompt to: ${revisedPrompt}`,
    !shown && "It's too large to show in the chat, so open the file to see it.",
  ]
    .filter(Boolean)
    .join(' ');

const generateImageTool = ({ folder, rules, auth = readImageAuth, send }: ImageDependencies) =>
  defineTool({
    ...toolRegistration('generate_image'),
    // Only on the model's own turn, so a script can't spend the owner's quota in a loop.
    callers: ['model'],
    description: DESCRIPTION,
    parameters: PARAMETERS,
    execute: async (args, api, context) => {
      const format = args.format ?? 'png';
      const conversationId = String(api.conversationId);

      const inputs = await Promise.all(
        (args.images ?? []).map((path) => readInput(path, { api, context, rules })),
      );

      const image = await requestImage({
        prompt: args.prompt,
        format,
        conversationId,
        inputs,
        auth: await auth(),
        signal: context.abortSignal,
        ...(send ? { send } : {}),
      });

      const bytes = Buffer.from(image.data, 'base64');
      const directory = join(folder, conversationId);
      const path = join(directory, `${image.id}.${FILE_EXTENSIONS[format]}`);

      await mkdir(directory, { recursive: true });
      await writeFile(path, bytes, { mode: 0o600 });

      const shown = await chatCopy(bytes, FORMATS[format]).catch(
        () =>
          /* The generated image stays saved even if preparing its inline preview fails. */ undefined,
      );

      return {
        output: [
          {
            type: 'text' as const,
            text: savedImageText(path, image.revisedPrompt, Boolean(shown)),
          },
          ...(shown
            ? [{ type: 'image' as const, data: shown.data, mimeType: shown.mimeType }]
            : []),
        ],
      };
    },
  });

const IMAGES =
  'When the owner asks for a picture, or to change one, make it with generate_image, loaded with tool_search.';

export const createImageExtension = (dependencies: ImageDependencies, signedIn = hasImageLogin) =>
  defineExtension({
    name: 'durable.images',
    sections: [
      section('images', async ({ agent }) =>
        [...agent.tools, ...agent.deferred].some(
          ({ name }) => name === TOOL_NAMES.generate_image,
        ) && (await signedIn())
          ? IMAGES
          : undefined,
      ),
    ],
    tools: [generateImageTool(dependencies)],
  });
