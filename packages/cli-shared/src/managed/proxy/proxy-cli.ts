import { ADDRESSES } from '@visor/cli-shared/app/view';
import type { CliConfig } from '@visor/cli-shared/cli/config';
import { fail, succeed } from '@visor/cli-shared/cli/output';
import type { CommandContext } from '@visor/cli-shared/cli/program';
import { errorMessage } from '@visor/cli-shared/error-message';
import { colors } from '@visor/cli-shared/theme/colors';
import { defineCommand } from 'citty';

import { ensureProxy, openToNetwork, PROXY_DASHBOARD, proxyStatus, stopProxy } from './proxy';

const exit = (code: number): never => process.exit(code);

const attempt = async (action: () => Promise<number>) => {
  try {
    return exit(await action());
  } catch (error) {
    return exit(fail(errorMessage(error)));
  }
};

const printStatus = async (json: boolean) => {
  const status = await proxyStatus();

  if (json) {
    process.stdout.write(`${JSON.stringify(status)}\n`);

    return 0;
  }

  console.log(
    `${colors.text('Proxy')}      ${status.state === 'running' ? colors.success(status.state) : colors.warn(status.state)}`,
  );
  console.log(`${colors.text('Dashboard')}  ${colors.muted(status.dashboard)}`);

  if (await openToNetwork()) {
    console.log(
      colors.warn(
        'Other devices on your network can open these dev servers. `visor proxy stop` ends that.',
      ),
    );
  }

  if (!status.hosts.length) console.log(colors.secondary('No worktree routes.'));

  for (const host of status.hosts) console.log(`  http://${host}`);

  return 0;
};

// oxlint-disable-next-line visor/comments -- citty runs a command's own run after its subcommand too, but each subcommand exits, so run only answers a bare `visor proxy`
export const proxyCommand = <Config extends CliConfig>(context: CommandContext<Config>) =>
  defineCommand({
    meta: {
      description: 'Open the .localhost addresses, or start, stop or check the shared proxy',
    },
    run: () => context.openView({ name: 'worktrees', at: ADDRESSES }),
    subCommands: {
      status: defineCommand({
        meta: { description: 'Show whether the proxy runs, its dashboard and the hosts it routes' },
        args: { json: { type: 'boolean', description: 'Print one line of JSON' } },
        run: ({ args }) => attempt(() => printStatus(args.json === true)),
      }),
      start: defineCommand({
        meta: { description: 'Create the proxy if needed and start it' },
        run: () =>
          attempt(async () => {
            await ensureProxy();

            return succeed(`Proxy running at ${PROXY_DASHBOARD}`);
          }),
      }),
      stop: defineCommand({
        meta: {
          description: 'Stop the proxy; every worktree loses its .localhost names until it starts',
        },
        run: () =>
          attempt(async () =>
            succeed((await stopProxy()) ? 'Proxy stopped' : 'The proxy was not running'),
          ),
      }),
    },
  });
