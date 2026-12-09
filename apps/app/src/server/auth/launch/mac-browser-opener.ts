import { stat } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';

import { capture } from '~/server/processes/capture';

const execute = async (command: string, args: string[]) => {
  const { ok, stdout } = await capture([command, ...args], {
    timeout: 5000,
    maxBuffer: 4096,
    env: { PATH: '/usr/bin:/bin' },
  });

  if (!ok) throw new Error(`${command} failed.`);

  return stdout;
};

// NSWorkspace queries LaunchServices metadata; it does not script or launch an application.
const browserLookup = `ObjC.import('AppKit');
const workspace = $.NSWorkspace.sharedWorkspace;
const http = workspace.URLForApplicationToOpenURL($.NSURL.URLWithString('http://localhost/'));
const https = workspace.URLForApplicationToOpenURL($.NSURL.URLWithString('https://localhost/'));
if (http.isNil() || https.isNil() || !http.isEqual(https)) throw new Error('No common HTTP(S) browser.');
ObjC.unwrap(https.path);`;

export const createMacBrowserOpener =
  (options: { platform?: string; execute?: typeof execute } = {}) =>
  async (path: string) => {
    if ((options.platform ?? process.platform) !== 'darwin') {
      throw new Error('Trusted browser launch requires macOS.');
    }

    try {
      const run = options.execute ?? execute;

      const application = (
        await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', browserLookup])
      ).trim();

      if (
        !isAbsolute(application) ||
        resolve(application) !== application ||
        /\p{Cc}/u.test(application) ||
        !application.endsWith('.app') ||
        !(await stat(application)).isDirectory()
      ) {
        throw new Error('Invalid default browser application.');
      }

      await run('/usr/bin/open', ['-a', application, path]);
    } catch {
      throw new Error('The trusted local browser could not be opened.');
    }
  };
