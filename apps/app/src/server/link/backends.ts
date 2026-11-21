import {
  BackendActionSchema,
  type BackendStatus,
  BackendStatusSchema,
  LINK_BACKEND_PATH,
  type LinkedBackend,
} from '@visor/shared/link';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';

import { call, callerOf, type LinkState } from './trade';

const unavailable: BackendStatus = { bootId: '', available: false, restarting: false };
const own = (state: LinkState) => state.options.backendRestart?.status() ?? unavailable;

const request = (state: LinkState, bootId: string | undefined) => {
  if (!state.options.backendRestart || !own(state).available)
    throw new WorkflowControlError(
      'unavailable',
      'Restart is unavailable on this instance. Update Visor or restart it locally.',
    );

  if (own(state).bootId !== bootId)
    throw new WorkflowControlError(
      'invalid-request',
      'This backend has changed. Refresh before restarting it.',
    );

  return state.options.backendRestart.request(bootId);
};

const readBackend = async (state: LinkState, url: string): Promise<LinkedBackend> => {
  if (url === state.config?.self) return { url, backend: own(state) };

  try {
    const backend = BackendStatusSchema.safeParse(
      await call(state, url, LINK_BACKEND_PATH, { action: 'status' }),
    );

    return { url, ...(backend.success ? { backend: backend.data } : {}) };
  } catch {
    // An offline linked backend has no status to report.

    return { url };
  }
};

const restart = async (state: LinkState, { url, bootId }: { url?: string; bootId?: string }) => {
  const config = state.config;

  if (!config || !config.group.members.some((member) => member.url === url))
    throw new WorkflowControlError('invalid-request', 'Choose a linked instance.');

  if (typeof bootId !== 'string' || !bootId || bootId.length > 100)
    throw new WorkflowControlError('invalid-request', 'Check this backend before restarting it.');

  if (url === config.self) return request(state, bootId);

  const response = BackendStatusSchema.safeParse(
    await call(state, String(url), LINK_BACKEND_PATH, { action: 'restart', bootId }),
  );

  if (!response.success)
    throw new WorkflowControlError('unavailable', 'This instance did not confirm its restart.');

  return response.data;
};

const receive = async (state: LinkState, headers: Headers, input: unknown) => {
  if (!callerOf(state, headers)) return undefined;

  // Parsed only once the caller is known to be linked.
  const { action, bootId } = parseRequest(BackendActionSchema, input, 'Choose status or restart.');

  return action === 'status'
    ? { ...own(state), ...(await state.options.about?.()) }
    : request(state, bootId);
};

/** Another linked instance's status, asked briefly with this one's key, or why it won't say. */
const statusOf = async (state: LinkState, url: string) => {
  const status = BackendStatusSchema.safeParse(
    await call(state, url, LINK_BACKEND_PATH, { action: 'status' }, { timeoutMs: 5000 }),
  );

  if (!status.success)
    throw new WorkflowControlError('unavailable', "It sent a status this instance can't read.");

  return status.data;
};

export const createLinkedBackends = (state: LinkState) => ({
  all: (target?: string) =>
    Promise.all(
      (state.config?.group.members ?? [])
        .filter(({ url }) => target === undefined || target === url)
        .map(({ url }) => readBackend(state, url)),
    ),
  restart: (input: { url?: string; bootId?: string }) => restart(state, input),
  status: (url: string) => statusOf(state, url),
  receive: (headers: Headers, input: unknown) => receive(state, headers, input),
});
