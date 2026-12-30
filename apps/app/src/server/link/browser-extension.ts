import { readBoundedJson } from '@visor/shared/bounded-body';
import { ExtensionDeliveryError } from '@visor/shared/browser/browser-extension';
import { ExtensionControlRefusedError } from '@visor/shared/browser/browser-extension-control';
import { RequestError } from '@visor/shared/responses';
import { JsonObjectSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { EXTENSION_LINK_OPERATIONS } from './extension-operations';
import type {
  ExtensionLinkedOperation,
  ExtensionLinkedRequest,
  ExtensionLinkedResponse,
} from './extension-operations';
import { unreachable } from './peer-call';
import { certificateError } from './tls-errors';
import { post } from './trade';
import type { LinkState } from './trade';

const RESPONSES: {
  [K in ExtensionLinkedOperation]: { response: z.core.$ZodType<ExtensionLinkedResponse<K>> };
} = EXTENSION_LINK_OPERATIONS;

const refusalOf = (
  response: Response,
  value: Record<string, unknown> | undefined,
  contract: (typeof EXTENSION_LINK_OPERATIONS)[ExtensionLinkedOperation],
) => {
  const json =
    response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ===
    'application/json';

  const known = contract.deliveryErrors?.safeParse(
    json && value && Object.keys(value).length === 1 ? { ...value, status: response.status } : null,
  );

  if (known?.success) return new ExtensionDeliveryError(known.data.code);

  if (response.status === 503 && json && contract.refusal?.safeParse(value).success) {
    return new ExtensionControlRefusedError(
      'Connected tab access was refused. Choose an approved tab.',
    );
  }

  return new RequestError(
    'unavailable',
    'The linked Visor could not complete the extension request. Open its desktop window and try again.',
  );
};

const changed = () => new RequestError('unavailable', 'The linked instance changed.');

type MemberCall = { path: string; input: unknown; responseLimit: number };

const memberCall = async (
  state: LinkState,
  url: string,
  { path, input, responseLimit }: MemberCall,
  signal?: AbortSignal,
) => {
  const config = state.config;
  const member = config?.group.members.find((item) => item.url === url && item.url !== config.self);

  if (!config || !member) {
    throw new RequestError('invalid-request', 'Choose a currently linked instance.');
  }

  const current = () =>
    state.config === config &&
    state.config.group.members.some((item) => item.url === url && item.key === member.key);

  const combined = AbortSignal.any([AbortSignal.timeout(12_000), ...(signal ? [signal] : [])]);

  const response = await post(state, url, path, input, {
    signal: combined,
    signedBy: config,
  }).catch((error: unknown) => {
    throw certificateError(error)
      ? unreachable(url, error)
      : new RequestError(
          'unavailable',
          'The linked Visor is not answering. Open its desktop window and try again.',
        );
  });

  if (!current()) throw changed();

  const read = await readBoundedJson(response.body, {
    limit: response.ok ? responseLimit : 4096,
    deadline: 3000,
    signal: combined,
  }).catch(() => {
    if (response.ok) {
      throw new RequestError('unavailable', 'The linked Visor sent a reply it couldn’t read.');
    }

    return undefined;
  });

  if (!current()) throw changed();

  return { response, read };
};

export const extensionRequest = async <O extends ExtensionLinkedOperation>(
  state: LinkState,
  url: string,
  path: O,
  body: ExtensionLinkedRequest<NoInfer<O>>,
  signal?: AbortSignal,
): Promise<ExtensionLinkedResponse<O>> => {
  const contract = EXTENSION_LINK_OPERATIONS[path];

  if (!contract) throw new RequestError('invalid-request', 'Unknown extension operation.');

  const { response, read } = await memberCall(
    state,
    url,
    { path, input: contract.request.parse(body), responseLimit: contract.responseLimit },
    signal,
  );

  const object = z.safeParse(JsonObjectSchema, read);
  const value = object.success ? object.data : undefined;

  if (!response.ok) {
    throw refusalOf(response, value, contract);
  }

  return z.parse(RESPONSES[path].response, value);
};
