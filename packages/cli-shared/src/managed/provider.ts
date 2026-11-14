import type { ManagedEndpoint as Endpoint, ManagedService } from '@visor/shared/managed-protocol';

export type Launch = {
  service: string;
  command: string;
  args: string[];
  /** Defaults to the worktree. */
  cwd?: string;
  env?: Record<string, string>;
};

export type ContainerPlan = {
  setupFiles?: string[];
  compose: Record<string, unknown>;
  ports: Record<string, number>;
  install?: string[];
  /**
   * Copies the owner's database into the container before `initialize`, as a command in `service`
   * with its password on stdin. `source` names it in errors.
   */
  restore?: { service: string; command: string[]; input: string; source: string };
  initialize: string[];
  /** What the plan relies on in the repo that's missing or changed, as one line each; empty when fine. */
  check?: () => Promise<string[]>;
  /** What the agent should know about the running stack, like how its test users sign in. */
  notes?: string[];
  /** Runs after every start, for state that doesn't survive a restart, like an emulator's users. */
  refresh?: string[];
  launches: (endpoints: Endpoint[]) => Promise<Launch[]> | Launch[];
};

export type ManagedProvider = {
  /** Its id, which `managed provider` reports to Visor. */
  name: string;
  /** Serves any repository no other provider claims; `selectProvider` marks the CLI's fallback. */
  generic?: boolean;
  maintenance?: {
    rebuild?: string[];
    diagnostics?: { tools?: string[]; databaseHost?: string };
  };
  /**
   * Proxy names the stack's own config expects, instead of ones from the repository's name. Its
   * containers then need a host before prepare or start, and resolve those names to themselves.
   */
  hosts?: {
    /** The name under `.localhost`, in place of the repository's. */
    domain: string;
    /** Each service's label, where it isn't the service's own name. */
    services: Record<string, string>;
  };
  container?: ((workspace: string, host?: string) => ContainerPlan) | 'devcontainer';
  services: ManagedService[];
  /** The command for each service, after any env files its ports need are written. */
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

/** The managed proxy's container and network. */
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
