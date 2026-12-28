import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';

import { ItemDoc } from '~/server/workflow/documents';

import { createGoogleAccount } from './account';
import { applyGoogleUpdate } from './config';
import type { GoogleCredentials } from './config';
import { createGwsRunner } from './gws';
import { createGoogleExtension } from './tools';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const LOGIN: GoogleCredentials = {
  clientId: 'client.apps.googleusercontent.com',
  clientSecret: 'client-secret',
  refreshToken: 'refresh-token',
};

const fakeGoogle = (answer: 'ok' | 'revoked' = 'ok') => {
  const calls = { minted: 0, forms: [] as string[] };

  const request = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );

    if (url.pathname === '/token') {
      calls.minted += 1;
      calls.forms.push(
        typeof init?.body === 'string'
          ? init.body
          : init?.body instanceof URLSearchParams
            ? init.body.toString()
            : '',
      );

      return answer === 'ok'
        ? Response.json({ access_token: `access-${calls.minted}`, expires_in: 3600 })
        : Response.json(
            { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' },
            { status: 400 },
          );
    }

    return Response.json({
      email: 'agent@example.com',
      scope:
        'https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/calendar',
    });
  }) as typeof fetch;

  return { request, calls };
};

test('mints a token from the saved login and reuses it until it nears expiry', async () => {
  const { request, calls } = fakeGoogle();
  let now = 0;

  const account = createGoogleAccount({
    credentials: async () => LOGIN,
    fetch: request,
    now: () => now,
  });

  expect(await account.token()).toBe('access-1');
  expect(calls.forms[0]).toContain('grant_type=refresh_token');
  now = 3_500_000;
  expect(await account.token()).toBe('access-1');
  now = 3_560_000;
  expect(await account.token()).toBe('access-2');
  account.reset();
  expect(await account.token()).toBe('access-3');
});

test('reports the account and scopes, or why Google turned the login down', async () => {
  const ok = createGoogleAccount({ credentials: async () => LOGIN, fetch: fakeGoogle().request });

  expect(await ok.check()).toEqual({
    connected: true,
    account: 'agent@example.com',
    scopes: ['gmail.modify', 'calendar'],
  });

  const revoked = createGoogleAccount({
    credentials: async () => LOGIN,
    fetch: fakeGoogle('revoked').request,
  });

  expect(await revoked.check()).toEqual({
    connected: false,
    error:
      'Google turned down the saved login (invalid_grant: Token has been expired or revoked.).',
  });
  expect(await createGoogleAccount({ credentials: async () => undefined }).check()).toBeUndefined();
});

test('a token Google turns down shows as an error and is minted again next time', async () => {
  const { request, calls } = fakeGoogle();
  let rejectInfo = true;

  const rejecting = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );

    return rejectInfo && url.pathname.endsWith('tokeninfo')
      ? Response.json(
          { error: 'invalid_token', error_description: 'Invalid Value' },
          { status: 400 },
        )
      : request(input, init);
  }) as typeof fetch;

  const account = createGoogleAccount({ credentials: async () => LOGIN, fetch: rejecting });

  expect(await account.check()).toEqual({
    connected: false,
    error: 'Google turned down the access token (Invalid Value).',
  });
  rejectInfo = false;
  expect((await account.check())?.connected).toBe(true);
  expect(calls.minted).toBe(2);
});

test('takes the gws export as pasted, and turns down anything else', () => {
  const exported = JSON.stringify({
    type: 'authorized_user',
    client_id: LOGIN.clientId,
    client_secret: LOGIN.clientSecret,
    refresh_token: LOGIN.refreshToken,
  });

  expect(applyGoogleUpdate({ credentials: exported })).toEqual(LOGIN);
  expect(applyGoogleUpdate({ remove: true })).toBeUndefined();
  expect(() => applyGoogleUpdate({ credentials: '{"client_id": "x"}' })).toThrow('gws auth export');
  expect(() => applyGoogleUpdate({ credentials: 'not json' })).toThrow();
});

const fakeGws = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gws-'));
  const binary = join(directory, 'gws');

  directories.push(directory);
  await writeFile(
    binary,
    `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(join(directory, 'cwd'))}, process.cwd());\nconst args = process.argv.slice(2);\nif (args.includes('empty')) { process.stderr.write('No messages found.'); process.exit(0); }\nif (args.includes('fail')) { process.stderr.write('Request had insufficient authentication scopes.'); process.exit(1); }\nrequire('node:fs').writeFileSync(${JSON.stringify(join(directory, 'env'))}, process.env.GOOGLE_WORKSPACE_CLI_TOKEN ?? '');\nprocess.stdout.write(JSON.stringify({ args }));\n`,
  );
  await chmod(binary, 0o755);

  return {
    binary,
    folder: directory,
    token: () => readFile(join(directory, 'env'), 'utf8'),
    cwd: () => readFile(join(directory, 'cwd'), 'utf8'),
  };
};

const chatApi = (general: boolean, cwd?: string, sandboxed = false) =>
  ({
    conversationId: 'chat-1',
    ...(cwd ? { env: { cwd } } : {}),
    snapshot: async (doc: unknown) =>
      doc === ItemDoc
        ? {
            item: {
              kind: 'chat',
              ...(general ? {} : { repository: '/repo' }),
              ...(sandboxed ? { sandboxed } : {}),
            },
          }
        : undefined,
  }) as unknown as ToolExecutionApi;

const runTool = async (
  binary: string,
  args: Record<string, unknown>,
  general = true,
  cwd?: string,
  sandboxed = false,
) => {
  const account = createGoogleAccount({
    credentials: async () => LOGIN,
    fetch: fakeGoogle().request,
  });

  const [tool] =
    createGoogleExtension({
      gws: createGwsRunner({ account, binary }),
      configured: async () => true,
    }).tools ?? [];

  if (!tool) throw new Error('Missing tool.');

  const result = await tool.execute(args, chatApi(general, cwd, sandboxed), BACKGROUND_CONTEXT);
  const [item] = result.output ?? [];

  return item?.type === 'text' ? item.text : '';
};

test('runs gws with params and a body, handing it the token through its environment only', async () => {
  const gws = await fakeGws();

  const output = await runTool(gws.binary, {
    args: ['gmail', 'users', 'messages', 'list'],
    params: { userId: 'me', q: 'is:unread' },
  });

  expect(JSON.parse(output)).toEqual({
    args: ['gmail', 'users', 'messages', 'list', '--params', '{"userId":"me","q":"is:unread"}'],
  });
  expect(output).not.toContain('access-1');
  expect(await gws.token()).toBe('access-1');
});

test('passes on what gws says when there is nothing to show', async () => {
  const gws = await fakeGws();

  expect(await runTool(gws.binary, { args: ['gmail', 'empty'] })).toBe('No messages found.');
});

test("runs gws in the chat's own directory, so relative paths land there", async () => {
  const gws = await fakeGws();

  await runTool(gws.binary, { args: ['drive', '+upload', './report.pdf'] }, true, gws.folder);
  expect(await realpath(await gws.cwd())).toBe(await realpath(gws.folder));
});

test('keeps the login out of reach, stays in general chats and passes on gws errors', async () => {
  const gws = await fakeGws();

  await expect(runTool(gws.binary, { args: ['auth', 'export', '--unmasked'] })).rejects.toThrow(
    'Start with a service',
  );
  await expect(runTool(gws.binary, { args: ['gmail', '+triage'] }, false)).rejects.toThrow(
    'only work in chats without a project',
  );
  await expect(runTool(gws.binary, { args: ['gmail', 'fail'] })).rejects.toThrow(
    'insufficient authentication scopes',
  );
});

test('a sandboxed chat keeps mail, calendar and tasks, with no file in or out', async () => {
  const gws = await fakeGws();
  const sandboxed = (args: string[]) => runTool(gws.binary, { args }, true, gws.folder, true);

  const body = `See notes.md/x and ${'a long line '.repeat(40)}`;

  for (const args of [
    ['gmail', '+triage'],
    ['gmail', '+send', '--to', 'ana@example.test', '--subject', 'Notes', '--body', body],
    ['gmail', '+send', '--to', 'ana@example.test', '--body', '@ana thanks, --output looks right'],
    ['calendar', '+agenda'],
    ['calendar', 'events', 'list', '--order-by', 'startTime'],
    ['tasks', 'tasklists', 'list'],
  ]) {
    expect(JSON.parse(await sandboxed(args))).toEqual({ args });
  }

  for (const args of [
    ['drive', '+upload', './report.pdf'],
    ['gmail', '+send', '--to', 'ana@example.test', '--attach', './state.sqlite'],
    ['gmail', '+send', '--to', 'ana@example.test', '--body', 'hi', '-a', './state.sqlite'],
    ['gmail', '+reply', '--message-id', 'm1', '--body', 'hi', '-a/tmp/state.sqlite'],
    ['gmail', 'users', 'messages', 'get', '--output', './mail.eml'],
    ['gmail', 'users', 'messages', 'get', '--output=/tmp/mail.eml'],
    ['gmail', 'users', 'messages', 'get', '-o/tmp/mail.eml'],
    ['gmail', 'users', 'drafts', 'create', '--upload', './draft.eml'],
  ]) {
    await expect(sandboxed(args)).rejects.toThrow('A sandboxed chat');
  }
});

test('a token minted while the login is reset is never cached or handed out', async () => {
  const google = fakeGoogle();
  const held = Promise.withResolvers<void>();

  const holding = (async (input: string | URL | Request, init?: RequestInit) => {
    await held.promise;

    return google.request(input, init);
  }) as typeof fetch;

  const account = createGoogleAccount({ credentials: async () => LOGIN, fetch: holding });
  const pending = account.token();

  account.reset();
  held.resolve();

  await expect(pending).rejects.toThrow('The Google login changed');
  expect(await account.token()).toBe('access-2');
});

test('Stop while the token is minted never runs gws', async () => {
  const gws = await fakeGws();
  const stop = new AbortController();
  const google = fakeGoogle();

  const stopping = (async (input: string | URL | Request, init?: RequestInit) => {
    stop.abort();

    return google.request(input, init);
  }) as typeof fetch;

  const account = createGoogleAccount({ credentials: async () => LOGIN, fetch: stopping });

  const [tool] =
    createGoogleExtension({
      gws: createGwsRunner({ account, binary: gws.binary }),
      configured: async () => true,
    }).tools ?? [];

  await expect(
    tool?.execute({ args: ['gmail', '+send'] }, chatApi(true), {
      ...BACKGROUND_CONTEXT,
      abortSignal: stop.signal,
    }),
  ).rejects.toThrow();
  await expect(gws.cwd()).rejects.toThrow();
});
