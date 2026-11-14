import { type AssistantMessage, isRetryableAssistantError } from '@earendil-works/pi-ai';

// Failures that pass or that are the provider's own trouble: limits that lift by themselves, quotas,
// timeouts, overload, server errors, cancelled requests, network drops and prompts that are too
// long. None of them says the model can't run here, so none marks it unavailable.
const PASSING = [
  /(?:^|\D)429(?:\D|$)/,
  /rate[ _-]?limit/i,
  /usage[ _-]?limit/i,
  /quota/i,
  /time[ds]? ?out/i,
  /overloaded/i,
  /(?:^|\()5\d\d(?:\D|$)/,
  /\b(?:internal|server) error\b/i,
  /\babort/i,
  /network|socket|ECONN|fetch failed/i,
  /context (?:length|window)|too long|too many tokens/i,
];

// What a provider says when a plan, subscription or permission keeps a listed model from running,
// with the word the owner sees for it. The first that matches names it.
const REFUSALS: [RegExp, string][] = [
  // Codex on a ChatGPT account that no longer includes the model.
  [/not supported when using codex with a chatgpt account/i, 'subscription'],
  [/\bsubscription\b/i, 'subscription'],
  [/not (?:included|available) (?:in|on|with) your (?:current )?(?:plan|tier)/i, 'plan'],
  [/upgrade your plan/i, 'plan'],
  [/(?:does not|doesn't|do not|don't) have access to (?:the |this )?model/i, 'no access'],
  [/not (?:authorized|allowed|permitted) to (?:use|access) (?:the |this )?model/i, 'no access'],
  [/\bpermission_error\b|\bpermission denied\b/i, 'no access'],
  [/\bmodel_not_found\b|\bmodel_not_supported\b|\bunsupported_model\b/i, 'not offered'],
  [/\bmodel\b[^.]{0,80}?\b(?:does not exist|is not supported|isn't supported)/i, 'not offered'],
];

// A rejected sign-in is the whole provider's, and it's often fixed outside Visor: a token refresh,
// Pi's own login or a new key. It never marks a model; if the sign-in is really gone, the model
// leaves the catalog and reads as missing until it's back.
const SIGN_IN =
  /(?:^|\D)401(?:\D|$)|\bauthentication_error\b|\binvalid[ _-]?api[ _-]?key\b|\bunauthorized\b/i;

// A status the provider put first, as `403 {...}`, `403: ...` or `Provider (403): ...`.
const STATUS = /^(?:[\w .-]{0,40}\()?(4\d\d)\b/;

// 403 and 404 are about the model only when the message says so.
const byStatus = (message: string) => {
  const status = STATUS.exec(message)?.[1];

  if (!/\bmodel\b/i.test(message)) return undefined;

  if (status === '403') return 'no access';

  return status === '404' ? 'not offered' : undefined;
};

/**
 * Why a provider refused a model it lists, from a failed response: the plan or subscription doesn't
 * include it, the account has no access, or the provider doesn't offer it. Anything Pi would retry,
 * a limit, a timeout, a server error or a rejected sign-in is undefined.
 */
export const refusalOf = (message: AssistantMessage) => {
  const text = message.errorMessage;

  if (message.stopReason !== 'error' || !text) return undefined;

  if (isRetryableAssistantError(message)) return undefined;

  if (SIGN_IN.test(text) || PASSING.some((pattern) => pattern.test(text))) return undefined;

  return REFUSALS.find(([pattern]) => pattern.test(text))?.[1] ?? byStatus(text);
};
