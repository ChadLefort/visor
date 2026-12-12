import { createSerial } from '~/server/runtime/serialize';

import { DEFAULT_HOSTNAME } from './rules';
import { LanSharingCleanupError, startLanSharing } from './sharing';
import type { SharingOptions, SharingStatus } from './sharing-schemas';

type SharingResource = Awaited<ReturnType<typeof startLanSharing>>;

type SharingFactory = typeof startLanSharing;

type RuntimeInput = {
  root: string;
  privateOrigin: string;
  assertOwner: () => Promise<void>;
  metadata: () => Promise<{ passwordConfigured: boolean }>;
  issue: (hostname: string) => Promise<{ cert: string; key: string }>;
  start?: SharingFactory;
};

type RuntimeState = {
  resource?: SharingResource;
  options?: SharingOptions;
  stopping: boolean;
  serial: ReturnType<typeof createSerial>;
};

const runtimeStatus = (state: RuntimeState): SharingStatus =>
  state.resource ? { state: state.resource.status(), url: state.resource.url } : { state: 'off' };

const startSharing = async (
  input: RuntimeInput,
  state: RuntimeState,
  validated: SharingOptions & { hostname: string },
) => {
  if (state.stopping) throw new Error('Backend is shutting down.');

  if (state.resource?.status() === 'failed') await stopSharing(state);

  if (state.resource && Bun.deepEquals(state.options, validated)) return runtimeStatus(state);

  if (state.resource) {
    throw new Error('Disable the current LAN sharing resource before enabling another.');
  }

  await input.assertOwner();

  const metadata = await input.metadata();

  if (!metadata.passwordConfigured) {
    throw new Error('Configure an owner password before enabling network access.');
  }

  const files = validated.certificateFile !== undefined;

  const tls = files ? undefined : await input.issue(validated.hostname);

  try {
    state.resource = await (input.start ?? startLanSharing)({
      ...validated,
      ...(tls ? { tls } : {}),
      root: input.root,
      privateOrigin: input.privateOrigin,
      assertOwner: input.assertOwner,
      passwordConfigured: metadata.passwordConfigured,
    });
  } catch (error) {
    if (error instanceof LanSharingCleanupError) state.resource = error.resource;

    throw error;
  }

  state.options = validated;

  return runtimeStatus(state);
};

const stopSharing = async (state: RuntimeState) => {
  if (state.resource) {
    await state.resource.close();
    state.resource = undefined;
    state.options = undefined;
  }

  return runtimeStatus(state);
};

export const createSharingRuntime = (input: RuntimeInput) => {
  const state: RuntimeState = { stopping: false, serial: createSerial() };
  const status = () => runtimeStatus(state);

  const share = (options: SharingOptions) => {
    const validated = { ...options, hostname: options.hostname ?? DEFAULT_HOSTNAME };

    if (state.stopping) return Promise.reject(new Error('Backend is shutting down.'));

    return state.serial(() => startSharing(input, state, validated));
  };

  const unshare = () => state.serial(() => stopSharing(state));

  const close = () => {
    state.stopping = true;

    return unshare().then(() => {});
  };

  // Where Home Assistant and a wall frame reach Visor while sharing is advertised: by the LAN
  // address itself, since neither Home Assistant's container nor Android 6 resolves `.local` names.
  const address = () => {
    if (state.resource?.status() !== 'advertising' || !state.options) return undefined;

    const { port } = new URL(state.resource.url);

    return {
      url: `https://${state.options.address}${port ? `:${port}` : ''}`,
      fingerprint: state.resource.fingerprint,
    };
  };

  const siteHost = () =>
    state.resource?.status() === 'advertising' ? state.resource.siteHost() : undefined;

  return { share, unshare, status, address, siteHost, close, options: () => state.options };
};
