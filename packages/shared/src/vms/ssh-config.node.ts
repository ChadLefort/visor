import { homedir } from 'node:os';
import { join } from 'node:path';

export const devvmSshConfig = () =>
  join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'devvm', 'ssh_config');
