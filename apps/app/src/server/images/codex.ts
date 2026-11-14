import { createParser } from 'eventsource-parser';

import type { ImageAuth } from './auth';
import type { Send } from './tokens';
import { SIGN_IN } from './tokens';

// ChatGPT's image route is private and its calls use up the owner's image quota, so a failure says
// what happened and leaves trying again to the owner. The request follows pi-codex-image-gen
// (Apache-2.0, Jose Mocito), the extension the owner uses in Pi's terminal app.
const RESPONSES_URL = 'https://chatgpt.com/backend-api/codex/responses';
// Which model routes the request; the backend picks the image model itself.
const ROUTING_MODEL = 'gpt-6-astra';
const REQUEST_TIMEOUT_MS = 5 * 60_000;
const MAX_RESPONSE_BYTES = 100 * 1024 * 1024;
const MAX_NOTE_LENGTH = 300;

type InputImage = { mimeType: string; data: string };

export type GeneratedImage = { id: string; data: string; revisedPrompt?: string };

type ImageRequest = {
  prompt: string;
  format: 'png' | 'jpeg' | 'webp';
  conversationId: string;
  inputs: InputImage[];
  auth: ImageAuth;
  signal?: AbortSignal;
  send?: Send;
};

const object = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const QUOTA = /quota|usage_limit|billing/;

const failureText = (error: unknown) => {
  const { code, type } = object(error);
  const name = `${String(code)} ${String(type)}`;

  if (QUOTA.test(name)) return 'Your ChatGPT image quota is used up. It comes back when it resets.';

  if (name.includes('moderation_blocked') || name.includes('image_generation_user_error'))
    return "ChatGPT wouldn't make this image. Change the prompt or the input images.";

  return "ChatGPT couldn't finish the image.";
};

const httpFailure = async (response: Response) => {
  if (response.status === 401) return `ChatGPT rejected the image sign-in. ${SIGN_IN}`;

  const body = object(
    await response
      .json()
      .catch(() => /* A non-JSON provider error still has its HTTP status to report. */ ({})),
  );

  return `The image request failed (HTTP ${response.status}). ${failureText(body.error)}`;
};

const asImage = (value: unknown): GeneratedImage | undefined => {
  const item = object(value);

  if (item.type !== 'image_generation_call') return undefined;

  if (item.status !== 'completed' || typeof item.result !== 'string' || !item.result)
    throw new Error('ChatGPT started the image but never finished it.');

  return {
    id: typeof item.id === 'string' && /^[\w-]{1,128}$/.test(item.id) ? item.id : 'image',
    data: item.result,
    ...(typeof item.revised_prompt === 'string' ? { revisedPrompt: item.revised_prompt } : {}),
  };
};

type StreamState = { image?: GeneratedImage; text: string; done: boolean };

const readEvent = (data: string, state: StreamState) => {
  if (!data || data === '[DONE]') return;

  const event = object(JSON.parse(data));

  switch (event.type) {
    case 'error':
    case 'response.failed':
      throw new Error(failureText(object(event.response).error ?? event.error ?? event));
    case 'response.incomplete':
      throw new Error('ChatGPT stopped before the image was done.');
    case 'response.output_text.delta':
      if (typeof event.delta === 'string') state.text = `${state.text}${event.delta}`;

      break;
    case 'response.output_item.done':
      state.image ??= asImage(event.item);
      break;
    case 'response.completed': {
      const { output } = object(event.response);

      state.image ??= (Array.isArray(output) ? output : []).map(asImage).find(Boolean);
      state.done = true;
      break;
    }
    default:
  }
};

/** Reads the event stream until the response is complete, holding on to the image it carries. */
export const readImageStream = async (response: Response) => {
  const state: StreamState = { text: '', done: false };
  const decoder = new TextDecoder();
  const parser = createParser({ onEvent: ({ data }) => readEvent(data, state) });
  let total = 0;

  const reader = response.body?.getReader();

  while (reader && !state.done) {
    const { done, value } = await reader.read();

    if (done) break;

    total += value.byteLength;

    if (total > MAX_RESPONSE_BYTES) throw new Error('The image response was too large.');

    parser.feed(decoder.decode(value, { stream: true }));
  }

  void reader?.cancel().catch(() => {
    // The image stream may already have closed after its final event.
  });

  // A last event the stream didn't end with a blank line still counts.
  if (!state.done) parser.feed(`${decoder.decode()}\n\n`);

  if (!state.done) throw new Error('The connection ended before the image was done.');

  return state;
};

const requestBody = ({ prompt, format, conversationId, inputs }: ImageRequest) => ({
  model: ROUTING_MODEL,
  store: false,
  stream: true,
  prompt_cache_key: conversationId,
  instructions:
    'You are generating bitmap image assets. For this request, call the image_generation tool exactly once. Do not answer with only text unless image generation is unavailable.',
  input: [
    {
      role: 'user',
      content: [
        { type: 'input_text', text: prompt },
        ...inputs.map(({ mimeType, data }) => ({
          type: 'input_image',
          image_url: `data:${mimeType};base64,${data}`,
        })),
      ],
    },
  ],
  tools: [{ type: 'image_generation', output_format: format }],
  tool_choice: 'auto',
  parallel_tool_calls: false,
  text: { verbosity: 'low' },
});

/** Asks ChatGPT for one image, once. Errors never carry the token or the response's own text. */
export const requestImage = async (request: ImageRequest): Promise<GeneratedImage> => {
  const { auth, signal, send = fetch } = request;

  const response = await send(RESPONSES_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.token}`,
      'chatgpt-account-id': auth.accountId,
      originator: 'pi',
      'User-Agent': 'visor',
      'OpenAI-Beta': 'responses=experimental',
      accept: 'text/event-stream',
      'content-type': 'application/json',
    },
    body: JSON.stringify(requestBody(request)),
    redirect: 'error',
    signal: AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), ...(signal ? [signal] : [])]),
  }).catch((error: unknown) => {
    if (signal?.aborted) throw error;

    throw new Error("Couldn't reach ChatGPT for the image. Check the connection first.");
  });

  if (!response.ok) throw new Error(await httpFailure(response));

  const { image, text } = await readImageStream(response);

  if (image) return image;

  // What the model said instead, usually why. A token-shaped string never goes further.
  const note = text
    .replace(/\beyJ[\w.-]*/g, '[hidden]')
    .trim()
    .slice(0, MAX_NOTE_LENGTH);

  throw new Error(note ? `ChatGPT didn't make an image: ${note}` : "ChatGPT didn't make an image.");
};
