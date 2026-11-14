import { readBoundedJson } from '@visor/shared/bounded-body';
import { ExtensionDeliveryError } from '@visor/shared/browser-extension';
import { ExtensionControlRefusedError } from '@visor/shared/browser-extension-control';
import {
  EXTENSION_LINK_OPERATIONS,
  type ExtensionLinkedOperation,
  type ExtensionLinkedRequest,
  type ExtensionLinkedResponse,
} from '@visor/shared/browser-extension-linked';
import { isRecord } from '@visor/shared/json-shape';
import { LINK_INSTANCE_HEADER } from '@visor/shared/link';
import { WorkflowControlError } from '@visor/shared/responses';

import type { LinkState } from './trade';

export const extensionRequest = async <O extends ExtensionLinkedOperation>(
  state: LinkState,
  url: string,
  path: O,
  body: ExtensionLinkedRequest<NoInfer<O>>,
  signal?: AbortSignal,
): Promise<ExtensionLinkedResponse<O>> => {
  const contract = EXTENSION_LINK_OPERATIONS[path];

  if (!contract) throw new WorkflowControlError('invalid-request', 'Unknown extension operation.');

  const input = contract.request.parse(body);

  const config = state.config;

  const member = config?.group.members.find((item) => item.url === url && item.url !== config.self);

  const current = () =>
    state.config === config &&
    state.config?.group.members.some(
      (item) => item.url === url && item.keyHash === member?.keyHash,
    );

  if (!config || !member)
    throw new WorkflowControlError('invalid-request', 'Choose a currently linked instance.');

  const combined = AbortSignal.any([AbortSignal.timeout(12_000), ...(signal ? [signal] : [])]);

  const response = await (state.options.fetch ?? fetch)(`${url}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.key}`,
      [LINK_INSTANCE_HEADER]: config.self,
    },
    body: JSON.stringify(input),
    redirect: 'error',
    signal: combined,
  }).catch(() => {
    throw new WorkflowControlError(
      'unavailable',
      'The linked Visor is not answering. Open its desktop window and try again.',
    );
  });

  if (!current()) throw new WorkflowControlError('unavailable', 'The linked instance changed.');

  const read = await readBoundedJson(response.body, {
    limit: response.ok ? contract.responseLimit : 4096,
    deadline: 3_000,
    signal: combined,
  }).catch(() => {
    if (response.ok)
      throw new WorkflowControlError(
        'unavailable',
        'The linked Visor sent a reply it couldn’t read.',
      );

    return undefined;
  });

  const value = isRecord(read) ? read : undefined;

  if (!current()) throw new WorkflowControlError('unavailable', 'The linked instance changed.');

  if (!response.ok) {
    const json =
      response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ===
      'application/json';

    const known = contract.deliveryErrors?.safeParse(
      json && value && Object.keys(value).length === 1
        ? { ...value, status: response.status }
        : null,
    );

    if (known?.success) throw new ExtensionDeliveryError(known.data.code);

    if (response.status === 503 && json && contract.refusal?.safeParse(value).success)
      throw new ExtensionControlRefusedError(
        'Connected tab access was refused. Choose an approved tab.',
      );

    throw new WorkflowControlError(
      'unavailable',
      'The linked Visor could not complete the extension request. Open its desktop window and try again.',
    );
  }

  return contract.response.parse(value) as ExtensionLinkedResponse<O>;
};
