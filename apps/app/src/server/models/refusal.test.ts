import { expect, test } from 'bun:test';

import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';

import { refusalOf, signInRefused } from './refusal';

const failed = (errorMessage: string) =>
  fauxAssistantMessage('', { stopReason: 'error', errorMessage });

test('plan, subscription and access refusals say why', () => {
  for (const [message, why] of [
    [
      "The 'gpt-6-luna' model is not supported when using Codex with a ChatGPT account.",
      'subscription',
    ],
    [
      '{"detail":"The \'gpt-6-luna\' model is not supported when using Codex with a ChatGPT account."}',
      'subscription',
    ],
    ['400: Your subscription has expired. Renew it to keep using this model.', 'subscription'],
    ['This model is not available on your current plan.', 'plan'],
    ['403: The organization does not have access to model gpt-6-sol.', 'no access'],
    ['403 {"type":"error","error":{"type":"permission_error","message":"Denied"}}', 'no access'],
    ['404 {"error":{"code":"model_not_found","message":"Unknown"}}', 'not offered'],
    ['The model `gpt-9` does not exist or you do not have access to it.', 'not offered'],
    ['404: model: claude-retired', 'not offered'],
  ] as const) {
    expect(refusalOf(failed(message))).toBe(why);
  }
});

test('a rejected sign-in is the whole provider’s, so it never marks a model', () => {
  for (const message of [
    '401 {"error":{"message":"Invalid credentials"}}',
    'OpenAI (401): Incorrect API key provided',
    '400 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
    'Invalid API key for this model.',
    'No API key for provider: anthropic',
    'Meta session expired (status 400). Run `/login meta` to sign in again.',
  ]) {
    expect(refusalOf(failed(message))).toBeUndefined();
    expect(signInRefused(message)).toBe(true);
  }

  expect(signInRefused('The provider is overloaded.')).toBe(false);
});

test('what Pi retries, limits, timeouts and server errors never mark a model', () => {
  for (const message of [
    '',
    '429 {"error":{"message":"Rate limit reached for gpt-6-luna"}}',
    'You have hit your ChatGPT usage limit (plus plan). Try again in ~12 min.',
    'You exceeded your current quota, please check your plan and billing details.',
    'The model stream timed out: nothing arrived for 3 minutes.',
    '529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}',
    '500: The model produced an internal error.',
    'OpenAI (503): The subscription service is down',
    'Request was aborted',
    'fetch failed',
    "This model's maximum context length is 200000 tokens. Your prompt is too long.",
    '404: Not Found',
    '403: Forbidden',
    'Image input is not supported by this provider.',
    'Unsupported parameter: reasoning is not supported with this model.',
  ]) {
    expect(refusalOf(failed(message))).toBeUndefined();
  }

  // Pi's own classifier says retry, so a subscription word in a server-busy message doesn't count.
  expect(refusalOf(failed('server_busy: subscription checks are slow, try again'))).toBeUndefined();
  expect(refusalOf(fauxAssistantMessage('Done.'))).toBeUndefined();
});
