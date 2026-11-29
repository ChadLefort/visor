import type { ManagedEndpoint as Endpoint, ManagedService } from '@visor/shared/managed-services';

export type Launch = {
  service: string;
  command: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string>;
};

export type ContainerPlan = {
  setupFiles?: string[];
  compose: Record<string, unknown>;
  ports: Record<string, number>;
  install?: string[];
  restore?: { service: string; command: string[]; input: string; source: string };
  initialize: string[];
  check?: () => Promise<string[]>;
  notes?: string[];
  refresh?: string[];
  launches: (endpoints: Endpoint[]) => Promise<Launch[]> | Launch[];
};

export type ManagedProvider = {
  name: string;
  generic?: boolean;
  maintenance?: {
    rebuild?: string[];
    diagnostics?: { tools?: string[]; databaseHost?: string };
  };
  hosts?: {
    domain: string;
    services: Record<string, string>;
  };
  container?: ((workspace: string, host?: string) => ContainerPlan) | 'devcontainer';
  services: ManagedService[];
  launches: (workspace: string, endpoints: Endpoint[]) => Promise<Launch[]> | Launch[];
  phone?: (
    workspace: string,
    service: string,
    endpoints: Endpoint[],
    port: number,
    directory: string,
  ) => Promise<Launch>;
};

/** The Docker label tying a container to its worktree. Named before Visor, kept so running stacks stay found. */
export const WORKSPACE_LABEL = 'pi.workspace';

export const PROXY_NAME = 'visor-managed-proxy';

/**
 * The proxy's hostname on each stack network, which workspace containers forward port 80 to. It
 * keeps the proxy's name from before the rename, which running stacks' containers still use.
 */
export const PROXY_HOST = 'managed-proxy';

export class ManagedError extends Error {
  override name = 'ManagedError';
}

export const hostRequired = (provider: ManagedProvider) =>
  new ManagedError(
    `${provider.name} container prepare/start requires a host for its fixed service names.`,
  );
