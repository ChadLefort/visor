import { randomBytes } from 'node:crypto';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { getLogger } from '@logtape/logtape';
import { LOCAL_LAUNCH_PATH } from '@visor/shared/auth/backend-sign-in';

import { privateFilePath, writePrivateFile } from '~/server/files/private-files';

import { createMacBrowserOpener } from './mac-browser-opener';

const logger = getLogger(['visor', 'auth', 'launch', 'browser-handoff']);

export class BrowserHandoffCleanupError extends Error {}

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
