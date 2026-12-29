import { basename } from 'node:path';

import { vmExec } from '@visor/cli-shared/vms/devvm';
import type { ManagedRequest } from '@visor/shared/cli/managed-protocol';
import { ManagedEndpointSchema } from '@visor/shared/cli/managed-services';
import type { ManagedEndpoint } from '@visor/shared/cli/managed-services';
import * as z from 'zod/mini';

import { runDocker } from '../docker/run';
import type { DockerRun } from '../docker/run';
import { ManagedError } from '../provider';
import type { ManagedProvider } from '../provider';
import {
  awaitRoutes,
  ensureProxy,
  HostSchema,
  removeCopyRoutes,
  routeFileName,
  routeKey,
  saveRouting,
  serviceOrigin,
  suffixInCopy,
  traefikProbe,
  writeRoutes,
} from '../proxy/proxy';
import type { ProxyProbe, Routing } from '../proxy/proxy';
import { workspaceFiles } from '../workspace-files';
import { vmFolderOf } from './vm-workspace';

const MOST_WORKTREES = 200;

const ServedSchema = z.object({
  services: z.array(z.pick(ManagedEndpointSchema, { service: true, port: true })),
});

const NamedSchema = z.object({ host: HostSchema });

type Served = { host?: string; services: Pick<ManagedEndpoint, 'service' | 'port'>[] };

const READ_WORKTREES = `common=$(git rev-parse --path-format=absolute --git-common-dir) || exit 1
show() { if [ -f "$1" ]; then base64 < "$1" | tr -d '\\n'; else printf -- -; fi; }
row() { printf '%s ' "$1"; show "$2/$3"; printf ' '; show "$2/$4"; echo; }
row copy "$common" "$1" "$2"
for dir in "$common"/worktrees/*/; do
  [ -f "$dir/$1" ] && row worktree "$dir" "$1" "$2"
done
exit 0`;

const decoded = (text = '-'): unknown =>
  text === '-' ? undefined : JSON.parse(Buffer.from(text, 'base64').toString());

const readServed = async (workspace: string): Promise<Served[]> => {
  const folder = await vmFolderOf(workspace);

  if (!folder) throw new ManagedError(`${workspace} doesn't run in a VM.`);

  const { routing, state } = await workspaceFiles(workspace);

  const { stdout, exitCode } = await vmExec(
    folder,
    folder,
    ['sh', '-c', READ_WORKTREES, 'served', basename(routing), basename(state)],
    { capture: true },
  );

  const rows = stdout.split('\n').filter(Boolean);

  if (exitCode !== 0 || rows.length > MOST_WORKTREES) {
    throw new ManagedError(`Couldn't read which dev servers run in the VM of ${folder}.`);
  }

  return rows.map((row) => {
    const [kind, routing, state] = row.split(' ');
    const { services } = z.parse(ServedSchema, decoded(state) ?? { services: [] });

    return kind === 'copy'
      ? { services }
      : { services, host: z.parse(NamedSchema, decoded(routing)).host };
  });
};

type PublishSystem = { run: DockerRun; proxy: ProxyProbe };

const localSystem: PublishSystem = { run: runDocker, proxy: traefikProbe };

const routingIn = (copy: Routing, host: string): Routing => ({
  host,
  repo: copy.repo,
  key: routeKey(`${copy.workspace}\n${host}`),
  workspace: copy.workspace,
});

// oxlint-disable-next-line visor/comments -- the VM writes what this reads, so its ports and names are checked here and its addresses worked out here
export const publish = async (
  provider: ManagedProvider,
  { workspace, portRange }: ManagedRequest<'publish'>,
  system = localSystem,
) => {
  const served = await readServed(workspace);
  const ports = served.flatMap(({ services }) => services.map(({ port }) => port));
  const outside = ports.filter((port) => port < portRange.min || port > portRange.max);

  if (outside.length) {
    throw new ManagedError(
      `${workspace}'s VM asked for ports outside ${portRange.min}–${portRange.max}: ${outside.join(', ')}.`,
    );
  }

  const copy = await saveRouting(workspace);
  const suffix = suffixInCopy(copy);

  const routed = served.map(({ host, services }) => {
    if (
      host !== undefined &&
      ![host, host.replace(/-\d+$/, '')].some((name) => name.endsWith(suffix))
    ) {
      throw new ManagedError(
        `${workspace}'s VM asked for the name ${host}, which isn't one of its own.`,
      );
    }

    const routing = host === undefined ? copy : routingIn(copy, host);

    return {
      routing,
      services: services.map(({ service, port }) => ({
        service,
        port,
        origin: serviceOrigin(provider, routing, service, port),
      })),
    };
  });

  const services = routed.flatMap((each) => each.services);

  if (services.length) await ensureProxy(system.run);

  const written = await Promise.all(
    routed.map((each) => writeRoutes(each.routing, each.services, { inVm: true })),
  );

  await removeCopyRoutes(
    workspace,
    routed.flatMap(({ routing, services }) =>
      services.map(({ service }) => routeFileName(routing.key, service)),
    ),
  );

  await awaitRoutes(
    {
      routers: Object.fromEntries(written.flatMap(({ routers }) => Object.entries(routers))),
      services: Object.fromEntries(written.flatMap(({ services }) => Object.entries(services))),
      hostnames: written.flatMap(({ hostnames }) => hostnames),
    },
    system.run,
    system.proxy,
  );

  return { services };
};
