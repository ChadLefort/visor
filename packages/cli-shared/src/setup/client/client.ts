import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { readRepositoryHere } from '@visor/cli-shared/chat/sidebar/place';
import { startDurable } from '@visor/cli-shared/cli/durable-cli';
import { runCapture } from '@visor/cli-shared/process/shell';
import { DEFAULT_APPLICATIONS, MAC_APP } from '@visor/shared/build/desktop-runtime';
import { BACKEND_LOG, VISOR_PROFILE } from '@visor/shared/profile/profile-layout';

import { terminalFont } from '../font/terminal-font';

const gitName = async () => {
  const { exitCode, stdout } = await runCapture('git', ['config', 'user.name']);

  return exitCode === 0 ? stdout.trim() || undefined : undefined;
};

const overSsh = Boolean(process.env.SSH_CONNECTION);

export const setupClient = {
  // oxlint-disable-next-line visor/comments -- the log is there from the first start, but a password reset can make the database first; a VM's Visor starts from outside it
  neverStarted: () =>
    !process.env.VISOR_VM_FOLDER && !existsSync(join(homedir(), VISOR_PROFILE, BACKEND_LOG)),
  start: startDurable,
  gitName,
  repositoryHere: readRepositoryHere,
  overSsh,
  hasApp: !overSsh && existsSync(join(DEFAULT_APPLICATIONS, MAC_APP)),
  needsPassword: process.platform === 'linux' || overSsh,
  font: process.env.TERM_PROGRAM === 'Apple_Terminal' && !overSsh ? terminalFont : undefined,
};

export type SetupClient = typeof setupClient;
