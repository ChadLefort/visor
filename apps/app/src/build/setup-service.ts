import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { build } from 'plist';

export const BACKEND_CLI = 'src/server/local-backend/cli.ts';
export const LAUNCH_AGENT = 'dev.visor.backend';
export const SYSTEMD_SERVICE = 'visor';

export const systemdUnitPath = (home: string) =>
  join(home, '.config/systemd/user', `${SYSTEMD_SERVICE}.service`);

const shareArguments = (hostname: string | undefined) =>
  hostname ? `share --hostname ${hostname}` : 'share';

export const systemdUnit = (repo: string, hostname: string | undefined, bun: string) => `[Unit]
Description=Visor backend

[Service]
# The CLI starts the backend as its own process and returns, so the unit stays active after it exits.
Type=oneshot
RemainAfterExit=yes
WorkingDirectory=${repo}
ExecStart="${bun}" ${BACKEND_CLI} start
# LAN HTTPS for a reverse proxy or phones; the backend keeps running if this fails.
ExecStart=-"${bun}" ${BACKEND_CLI} ${shareArguments(hostname)}
ExecStop="${bun}" ${BACKEND_CLI} stop
TimeoutStartSec=180
TimeoutStopSec=120

[Install]
WantedBy=default.target
`;

export const systemdCheckout = async (home: string) =>
  /^WorkingDirectory=(.+)$/m
    .exec(await readFile(systemdUnitPath(home), 'utf8').catch(() => ''))?.[1]
    ?.trim();

// launchd keeps a job's processes only while it runs, so the detached backend needs AbandonProcessGroup.
export const launchAgent = (repo: string, hostname: string | undefined, log: string, bun: string) =>
  build({
    Label: LAUNCH_AGENT,
    ProgramArguments: [
      '/bin/sh',
      '-c',
      `"$0" ${BACKEND_CLI} start && "$0" ${BACKEND_CLI} ${shareArguments(hostname)}`,
      bun,
    ],
    WorkingDirectory: repo,
    RunAtLoad: true,
    AbandonProcessGroup: true,
    StandardErrorPath: log,
  });
