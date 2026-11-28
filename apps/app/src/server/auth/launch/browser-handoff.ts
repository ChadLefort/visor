import { randomBytes } from 'node:crypto';
import { mkdtemp, rmdir, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { getLogger } from '@logtape/logtape';

import { privateFilePath, writePrivateFile } from '~/server/files/private-files';
import { capture } from '~/server/processes/capture';

import { LOCAL_LAUNCH_PATH } from './local-launch-route';

const logger = getLogger(['visor', 'auth', 'launch', 'browser-handoff']);

export class BrowserHandoffCleanupError extends Error {}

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
  (
    options: {
      platform?: string;
      resolveBrowserApplication?: () => Promise<string>;
      execute?: typeof execute;
    } = {},
  ) =>
  async (path: string) => {
    if ((options.platform ?? process.platform) !== 'darwin')
      throw new Error('Trusted browser launch requires macOS.');

    try {
      const run = options.execute ?? execute;

      const application = options.resolveBrowserApplication
        ? await options.resolveBrowserApplication()
        : (await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', browserLookup])).trim();

      if (
        !isAbsolute(application) ||
        resolve(application) !== application ||
        /\p{Cc}/u.test(application) ||
        !application.endsWith('.app') ||
        !(await stat(application)).isDirectory()
      )
        throw new Error('Invalid default browser application.');

      await run('/usr/bin/open', ['-a', application, path]);
    } catch {
      throw new Error('The trusted local browser could not be opened.');
    }
  };

const openMacFile = createMacBrowserOpener();

type HandoffAuth = {
  issuePrivateClaim: () => Promise<{ claim: string; origin: string }>;
  cancelPrivateClaim?: (claim: string) => void;
};

type HandoffOptions = {
  directory: string;
  uid: number;
  openFile?: (path: string) => Promise<void>;
  keepAlive?: boolean;
};

// A fresh private folder for this launch; the claim is cancelled if it can't be made.
const launchDirectory = async (auth: HandoffAuth, claim: string, options: HandoffOptions) => {
  try {
    const root = dirname(
      await privateFilePath(join(options.directory, 'launch'), options.uid, true),
    );

    return await mkdtemp(join(root, 'launch-'));
  } catch (error) {
    auth.cancelPrivateClaim?.(claim);
    throw error;
  }
};

// A page that posts the claim to the local launch route as soon as the browser opens it.
const writeLaunchPage = async (
  directory: string,
  uid: number,
  claim: { claim: string; origin: string },
  files: { remove: () => Promise<void> }[],
) => {
  const nonce = randomBytes(24).toString('base64url');

  const script = await writePrivateFile(
    join(directory, 'launch.js'),
    uid,
    "document.querySelector('form')?.requestSubmit();\n",
  );

  files.push(script);

  const csp = `default-src 'none'; script-src 'nonce-${nonce}'; form-action ${claim.origin}; base-uri 'none'`;

  const html = await writePrivateFile(
    join(directory, 'launch.html'),
    uid,
    `<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="${Bun.escapeHTML(csp)}"><title>Visor</title></head><body><form method="post" action="${Bun.escapeHTML(claim.origin)}${LOCAL_LAUNCH_PATH}"><input type="hidden" name="claim" value="${claim.claim}"><button type="submit">Open Visor</button></form><script nonce="${nonce}" src="${Bun.escapeHTML(pathToFileURL(script.path).href)}"></script></body></html>`,
  );

  files.push(html);

  return html.path;
};

export const createBrowserHandoff = async (auth: HandoffAuth, options: HandoffOptions) => {
  const claim = await auth.issuePrivateClaim();
  const directory = await launchDirectory(auth, claim.claim, options);
  const files: { remove: () => Promise<void> }[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closing: Promise<void> | undefined;

  const dispose = () =>
    (closing ??= (async () => {
      clearTimeout(timer);
      auth.cancelPrivateClaim?.(claim.claim);

      for (const file of [...files].reverse()) await file.remove();

      await rmdir(directory);
    })());

  try {
    await (options.openFile ?? openMacFile)(
      await writeLaunchPage(directory, options.uid, claim, files),
    );

    timer = setTimeout(() => {
      void dispose().catch(() => {
        logger.warning('The private browser handoff could not finish cleanup.');
      });
    }, 30_000);

    if (!options.keepAlive) {
      timer.unref();
    }

    return { dispose };
  } catch (error) {
    try {
      await dispose();
    } catch {
      throw new BrowserHandoffCleanupError('The private browser handoff could not close safely.');
    }

    throw error;
  }
};
