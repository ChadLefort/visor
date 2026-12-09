import {
  BackendActionSchema,
  BackendStatusSchema,
  LINK_BACKEND_PATH,
} from '@visor/shared/link/link';
import type { BackendStatus, LinkedBackend } from '@visor/shared/link/link';
import { parseRequest, RequestError } from '@visor/shared/responses';

import { call } from './trade';
import type { LinkState } from './trade';

const unavailable: BackendStatus = { bootId: '', available: false, restarting: false };
const own = (state: LinkState) => state.options.backendRestart?.status() ?? unavailable;

const request = (state: LinkState, bootId: string | undefined) => {
  if (!state.options.backendRestart || !own(state).available) {
    throw new RequestError(
      'unavailable',
      'Restart is unavailable on this instance. Update Visor or restart it locally.',
    );
  }

  if (own(state).bootId !== bootId) {
    throw new RequestError(
      'invalid-request',
      'This backend has changed. Refresh before restarting it.',
    );
  }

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
    return { url };
  }
};

const restart = async (state: LinkState, { url, bootId }: { url?: string; bootId?: string }) => {
  const config = state.config;

  if (!config || !config.group.members.some((member) => member.url === url)) {
    throw new RequestError('invalid-request', 'Choose a linked instance.');
  }

  if (typeof bootId !== 'string' || !bootId || bootId.length > 100) {
    throw new RequestError('invalid-request', 'Check this backend before restarting it.');
  }

  if (url === config.self) return request(state, bootId);

  const response = BackendStatusSchema.safeParse(
    await call(state, String(url), LINK_BACKEND_PATH, { action: 'restart', bootId }),
  );

  if (!response.success) {
    throw new RequestError('unavailable', 'This instance did not confirm its restart.');
  }

  return response.data;
};

export const parseBackendAction = (input: unknown) =>
  parseRequest(BackendActionSchema, input, 'Choose status or restart.');

type BackendAction = ReturnType<typeof parseBackendAction>;

const receive = async (state: LinkState, { action, bootId }: BackendAction) =>
  action === 'status'
    ? { ...own(state), ...(await state.options.about()) }
    : request(state, bootId);

const statusOf = async (state: LinkState, url: string) => {
  const status = BackendStatusSchema.safeParse(
    await call(state, url, LINK_BACKEND_PATH, { action: 'status' }, { timeoutMs: 5000 }),
  );

  if (!status.success) {
    throw new RequestError('unavailable', "It sent a status this instance can't read.");
  }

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
  receive: (asked: BackendAction) => receive(state, asked),
});
