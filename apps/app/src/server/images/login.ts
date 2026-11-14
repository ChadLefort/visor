import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';

import type { ProviderAuthInteraction } from '@earendil-works/pi-ai';

import { CLIENT_ID, requestTokens, type Send } from './tokens';

// Not pi-ai's openai-codex OAuth, though it's the same client: its errors can quote the token
// response, it takes a pasted code with no state to check, and it asks for a login method first.
const AUTHORIZE_URL = 'https://auth.openai.com/oauth/authorize';
const REDIRECT_URI = 'http://localhost:1455/auth/callback';
const CALLBACK_PORT = 1455;
const LOGIN_TIMEOUT_MS = 10 * 60_000;

const INVALID_CALLBACK =
  "That isn't the right address. Paste the whole address your browser ended up on.";

/** The code from where the sign-in page sent the browser, checked against this attempt. */
export const callbackCode = (input: string, state: string) => {
  const expected = new URL(REDIRECT_URI);
  const url = URL.canParse(input.trim()) ? new URL(input.trim()) : undefined;

  if (
    url?.origin !== expected.origin ||
    url.pathname !== expected.pathname ||
    url.searchParams.get('state') !== state
  )
    throw new Error(INVALID_CALLBACK);

  if (url.searchParams.has('error')) throw new Error('The image sign-in was declined.');

  const code = url.searchParams.get('code');

  if (!code || code.length > 4096) throw new Error(INVALID_CALLBACK);

  return code;
};

type Callback = { server: Server; code: Promise<string> };

// Waits for the sign-in page to send the browser back. Nothing from the address is shown again.
const listenForCallback = (state: string, port: number) =>
  new Promise<Callback>((resolve, reject) => {
    let settle: (code: string) => void = () => {};

    const code = new Promise<string>((done) => {
      settle = done;
    });

    const server = createServer((request, response) => {
      try {
        settle(callbackCode(new URL(request.url ?? '/', REDIRECT_URI).href, state));
        response
          .writeHead(200, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-store',
          })
          .end('Signed in. You can close this window and go back to Visor.');
      } catch {
        response
          .writeHead(400)
          .end('That sign-in link is out of date. Go back to Visor and try again.');
      }
    });

    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve({ server, code });
    });
  });

const signInPage = (state: string, verifier: string) => {
  const url = new URL(AUTHORIZE_URL);

  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    scope: 'openid profile email offline_access',
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    id_token_add_organizations: 'true',
    codex_cli_simplified_flow: 'true',
    originator: 'pi',
  }).toString();

  return url.href;
};

const stopping = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('The sign-in was cancelled.')), {
      once: true,
    });
  });

type LoginOptions = { send?: Send; port?: number };

/**
 * ChatGPT's sign-in for images. The page sends the browser back to this machine, so on a machine
 * across the network the owner pastes the address it ended up on instead.
 */
export const imageLogin = async (
  interaction: ProviderAuthInteraction,
  { send, port = CALLBACK_PORT }: LoginOptions = {},
) => {
  const signal = AbortSignal.any([interaction.signal, AbortSignal.timeout(LOGIN_TIMEOUT_MS)]);
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');

  const callback = await listenForCallback(state, port).catch(
    () =>
      /* When the loopback callback cannot bind, the login can still use pasted input. */ undefined,
  );

  try {
    interaction.notify({ type: 'auth_url', url: signInPage(state, verifier) });

    const pasted = interaction
      .prompt({
        type: 'manual_code',
        message: callback
          ? "If your browser ends up on a page that won't load, paste its address here:"
          : 'Sign in, then paste the address your browser ends up on:',
        placeholder: REDIRECT_URI,
        signal,
      })
      .then((input) => callbackCode(input, state));

    const code = await Promise.race([
      pasted,
      stopping(signal),
      ...(callback ? [callback.code] : []),
    ]);

    return await requestTokens(
      new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: CLIENT_ID,
        redirect_uri: REDIRECT_URI,
        code,
        code_verifier: verifier,
      }),
      signal,
      send,
    );
  } finally {
    callback?.server.close();
    callback?.server.closeAllConnections();
  }
};
