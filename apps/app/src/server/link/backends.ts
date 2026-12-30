import {
  BackendActionSchema,
  BackendStatusSchema,
  LINK_BACKEND_PATH,
} from '@visor/shared/link/link';
import type { BackendStatus, LinkedBackend } from '@visor/shared/link/link';
import { parseRequest, RequestError } from '@visor/shared/responses';

import type { RestartStatus } from '~/server/local-backend/restart';
import { updateStatus } from '~/server/new-release/updater';

import { call } from './trade';
import type { LinkState } from './trade';

const unavailable: RestartStatus = { bootId: '', available: false, restarting: false };

const withUpdate = ({ options }: LinkState, status: RestartStatus): BackendStatus => ({
  ...status,
  update: updateStatus(options.updater),
});

const own = (state: LinkState) =>
  withUpdate(state, state.options.backendRestart?.status() ?? unavailable);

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

  return withUpdate(state, state.options.backendRestart.request(bootId));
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
  parseRequest(BackendActionSchema, input, 'Choose status, restart or update.');

type BackendAction = ReturnType<typeof parseBackendAction>;

// oxlint-disable-next-line visor/comments -- another machine only says when to update, and this Visor asks GitHub for the latest version and gets it itself
const update = (state: LinkState) => {
  const { updater } = state.options;

  if (!updater) throw new RequestError('unavailable', 'This Visor can’t update itself.');

  // oxlint-disable-next-line visor/comments -- two machines can start an update of the same group at once, and restarting now would end this one's run before it reached the others
  if (updater.leads()) {
    throw new RequestError('unavailable', 'It’s updating the others itself, and comes last.');
  }

  void updater.update();

  return own(state);
};

const receive = async (state: LinkState, { action, bootId }: BackendAction) => {
  if (action === 'update') return update(state);

  if (action === 'restart') return request(state, bootId);

  return { ...own(state), ...(await state.options.about()) };
};

const ask = async (state: LinkState, url: string, action: 'status' | 'update') => {
  const status = BackendStatusSchema.safeParse(
    await call(state, url, LINK_BACKEND_PATH, { action }, { timeoutMs: 5000 }),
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
  status: (url: string) => ask(state, url, 'status'),
  update: (url: string) => ask(state, url, 'update'),
  receive: (asked: BackendAction) => receive(state, asked),
});
