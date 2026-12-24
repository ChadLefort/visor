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
import { memberCall } from './member-call';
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
    {
      path,
      input: contract.request.parse(body),
      deadlineMs: 12_000,
      readDeadlineMs: 3000,
      responseLimit: contract.responseLimit,
      refusalLimit: 4096,
      unreadable: () =>
        new RequestError('unavailable', 'The linked Visor sent a reply it couldn’t read.'),
      unanswered: () =>
        new RequestError(
          'unavailable',
          'The linked Visor is not answering. Open its desktop window and try again.',
        ),
    },
    signal,
  );

  const object = z.safeParse(JsonObjectSchema, read);
  const value = object.success ? object.data : undefined;

  if (!response.ok) {
    throw refusalOf(response, value, contract);
  }

  return z.parse(RESPONSES[path].response, value);
};
