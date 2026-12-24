import type { startBackendControl } from './control';

type Services = Pick<
  Parameters<typeof startBackendControl>[0],
  | 'sharing'
  | 'appearance'
  | 'launchTiming'
  | 'instances'
  | 'instanceList'
  | 'usage'
  | 'paneHost'
  | 'paneSeen'
  | 'mcpClients'
  | 'newRelease'
>;

const missing = () => {
  throw new Error('Not in this fixture.');
};

const missingAsync = async (): Promise<never> => missing();

export const fixtureServices: Services = {
  sharing: { share: missingAsync, unshare: missingAsync, status: missing },
  appearance: { read: missingAsync, choose: missingAsync },
  launchTiming: () => {},
  instances: missingAsync,
  instanceList: { next: missingAsync },
  usage: missingAsync,
  paneHost: missingAsync,
  paneSeen: () => {},
  mcpClients: { list: missingAsync, create: missingAsync, revoke: missingAsync },
  newRelease: missing,
};
