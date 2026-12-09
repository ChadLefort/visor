import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { userBinDirectory } from '~/server/processes/search-path';

// oxlint-disable-next-line visor/comments -- a login zsh's PATH order
// Visor lists the agent CLIs it finds in the home's bin directory among others, so a stand-in Pi there gives the
// phone's tests a Pi to start in the demo's Visor shells whatever this Mac has installed. A login zsh puts the
// system's paths first, so the home's .zprofile puts the stand-in back in front. Rex panes are the Rex server's shells,
// whose home brings its own stand-ins.
export const installDemoAgent = async (home: string) => {
  const bin = userBinDirectory(home);

  await mkdir(bin, { recursive: true });
  await writeFile(join(bin, 'pi'), "#!/bin/sh\necho 'The Visor demo stands in for Pi.'\n", {
    mode: 0o755,
  });
  await writeFile(join(home, '.zprofile'), `path=(${JSON.stringify(bin)} $path)\n`);
};
