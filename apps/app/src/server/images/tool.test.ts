import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';

import { sandboxRules } from '~/server/sandbox/rules';
import { ownPiDirectory } from '~/server/setup/pi-directory.fixture';

import { readImageStream, requestImage } from './codex';
import type { Send } from './codex';
import { accountIdOf } from './tokens';
import { createImageExtension } from './tool';

const piDirectory = ownPiDirectory();

const IMAGE = Buffer.from('fake image bytes').toString('base64');
const auth = { token: 'secret-token', accountId: 'account-1' };

const signedToken = `a.${Buffer.from(
  JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: 'account-2' } }),
).toString('base64url')}.c`;

const stream = (...events: object[]) =>
  new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''));

const finished = (id = 'ig_1') => [
  { type: 'response.created', response: { id: 'r' } },
  {
    type: 'response.output_item.done',
    item: { type: 'image_generation_call', id, status: 'completed', result: IMAGE },
  },
  { type: 'response.completed', response: { id: 'r' } },
];

const request = (send: Send) =>
  requestImage({
    prompt: 'A mock',
    format: 'png',
    conversationId: 'c1',
    inputs: [],
    auth,
    send,
  });

const signIn = (expires: number) =>
  writeFile(
    join(piDirectory, 'auth.json'),
    JSON.stringify({
      'codex-images': { type: 'oauth', access: signedToken, refresh: 'r', expires },
    }),
  );

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    [...directories.splice(0), join(piDirectory, 'auth.json')].map((path) =>
      rm(path, { recursive: true, force: true }),
    ),
  );
});

test('reads the image from a stream, even split across chunks or only in the final response', async () => {
  const text = finished()
    .map((event) => `data: ${JSON.stringify(event)}\n\n`)
    .join('');

  const split = new Response(
    new ReadableStream({
      start(controller) {
        const bytes = new TextEncoder().encode(text);

        for (let index = 0; index < bytes.length; index += 7) {
          controller.enqueue(bytes.slice(index, index + 7));
        }

        controller.close();
      },
    }),
  );

  expect((await readImageStream(split)).image).toMatchObject({ id: 'ig_1', data: IMAGE });

  const final = stream({
    type: 'response.completed',
    response: {
      output: [{ type: 'image_generation_call', id: 'ig_2', status: 'completed', result: IMAGE }],
    },
  });

  expect((await readImageStream(final)).image?.id).toBe('ig_2');
});

test('reads comments, CRLF, split data and a last event with no blank line after it', async () => {
  const [created, item, completed] = finished().map((event) => JSON.stringify(event));
  const delta = JSON.stringify({ type: 'response.output_text.delta', delta: 'Here' });
  const cut = delta.indexOf(',') + 1;

  const read = await readImageStream(
    new Response(
      [
        ': keep-alive\r\n\r\n',
        `event: response.created\r\ndata: ${created}\r\n\r\n`,
        // Data split over lines joins with a newline, which JSON reads as whitespace.
        `data:${delta.slice(0, cut)}\ndata:${delta.slice(cut)}\n\n`,
        `data: ${JSON.stringify({ type: 'response.output_text.delta', delta: ' it is' })}\n\n`,
        `data: ${item}\n\n`,
        `data: ${completed}\n`,
      ].join(''),
    ),
  );

  expect(read).toMatchObject({ done: true, text: 'Here it is', image: { id: 'ig_1' } });
});

test('makes one request, with the sign-in, and says why when no image comes back', async () => {
  const calls: RequestInit[] = [];

  const send: Send = (_url, init) => {
    calls.push(init);

    return Promise.resolve(stream(...finished()));
  };

  expect((await request(send)).data).toBe(IMAGE);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.headers).toMatchObject({
    Authorization: 'Bearer secret-token',
    'chatgpt-account-id': 'account-1',
  });

  const answers =
    (response: Response): Send =>
    () =>
      Promise.resolve(response);

  await expect(
    request(
      answers(
        stream(
          { type: 'response.output_text.delta', delta: 'No, because eyJabc.def' },
          { type: 'response.completed', response: {} },
        ),
      ),
    ),
  ).rejects.toThrow("ChatGPT didn't make an image: No, because [hidden]");
});

test('turns failures into plain words without passing on what the server said', async () => {
  const failing = (response: Response) => request(() => Promise.resolve(response));

  await expect(
    failing(
      new Response(JSON.stringify({ error: { code: 'usage_limit_reached', detail: 'private' } }), {
        status: 429,
      }),
    ),
  ).rejects.toThrow('quota is used up');
  await expect(failing(new Response('{}', { status: 401 }))).rejects.toThrow(
    'Settings, Image generation',
  );
  await expect(
    failing(
      stream({ type: 'response.failed', response: { error: { code: 'moderation_blocked' } } }),
    ),
  ).rejects.toThrow("wouldn't make this image");
  await expect(failing(new Response('data: {"type":"response.created"}\n\n'))).rejects.toThrow(
    'The connection ended',
  );
  await expect(request(() => Promise.reject(new Error('secret-token leaked')))).rejects.toThrow(
    "Couldn't reach ChatGPT",
  );
});

test('reads the account from a sign-in without ever repeating the token', () => {
  const token = (claims: object) =>
    `a.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.c`;

  expect(
    accountIdOf(token({ 'https://api.openai.com/auth': { chatgpt_account_id: 'acct-9' } })),
  ).toBe('acct-9');
  expect(() => accountIdOf('not-a-token')).toThrow('no ChatGPT account');
});

test('saves the original and hands the model the image and where it is', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-images-'));

  directories.push(directory);
  await signIn(Date.now() + 3_600_000);

  const sent: RequestInit[] = [];

  const extension = createImageExtension({
    directory,
    rules: [],
    send: (_url, init) => {
      sent.push(init);

      return Promise.resolve(stream(...finished()));
    },
  });

  const tool = extension.tools?.find((candidate) => candidate.name === 'generate_image');

  const result = await tool?.execute(
    { prompt: 'A mock' },
    { conversationId: 'c1', env: { cwd: directory } } as never,
    { abortSignal: undefined } as never,
  );

  const path = join(directory, 'c1', 'ig_1.png');

  expect(sent[0]?.headers).toMatchObject({
    Authorization: `Bearer ${signedToken}`,
    'chatgpt-account-id': 'account-2',
  });
  expect(await readFile(path, 'utf8')).toBe('fake image bytes');
  expect(result?.output).toEqual([
    { type: 'text', text: expect.stringContaining(`Saved the image to ${path}.`) },
    { type: 'image', data: IMAGE, mimeType: 'image/png' },
  ]);
});

test('a sandboxed chat can never send a hidden file as a reference, even through a link', async () => {
  const home = await mkdtemp(join(tmpdir(), 'pi-images-'));
  const profile = join(home, '.config', 'visor');

  directories.push(home);
  await mkdir(join(profile, 'chats'), { recursive: true });
  await writeFile(join(profile, 'state.sqlite'), 'secret database');
  await symlink(join(profile, 'state.sqlite'), join(home, 'innocent.png'));
  await signIn(Date.now() + 3_600_000);

  const sent: RequestInit[] = [];

  const extension = createImageExtension({
    directory: join(home, 'images'),
    rules: sandboxRules({ profile, home, platform: process.platform, agentDir: home }),
    send: (_url, init) => {
      sent.push(init);

      return Promise.resolve(stream(...finished()));
    },
  });

  const tool = extension.tools?.find((candidate) => candidate.name === 'generate_image');

  const apiFor = (item: { sandboxed?: true }) =>
    ({
      conversationId: 'c1',
      env: new NodeExecutionEnv({ cwd: home }),
      snapshot: async () => ({ item }),
    }) as never;

  const call = (item: { sandboxed?: true }) =>
    tool?.execute({ prompt: 'A mock', images: ['innocent.png'] }, apiFor(item), BACKGROUND_CONTEXT);

  await expect(call({ sandboxed: true })).rejects.toThrow('private to the app');
  expect(sent).toHaveLength(0);

  await call({});
  expect(sent).toHaveLength(1);
});

test('points the model at the image tool only while it is enabled and a sign-in can make images', async () => {
  const render = (enabled: boolean) => {
    const images = createImageExtension({
      directory: tmpdir(),
      rules: [],
      send: () => Promise.reject(new Error('Rendering the hint never asks ChatGPT.')),
    });

    const deferred = enabled ? (images.tools ?? []) : [];

    return images.sections?.[0]?.render(
      { agent: { tools: [], deferred } } as never,
      BACKGROUND_CONTEXT,
    );
  };

  expect(await render(true)).toBeUndefined();

  await signIn(0);

  expect(await render(true)).toContain('generate_image, loaded with tool_search');
  expect(await render(false)).toBeUndefined();
});
