import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';
import { readOwnedJson } from '@visor/shared/owned-json.node';

/**
 * JSON from one of Pi's settings files, or undefined when there's none. These hold no secrets, so
 * a Stow link is followed; only a regular file up to `maxBytes` is read.
 */
export const readSettingsJson = (path: string, maxBytes = 262_144): unknown => {
  try {
    const stat = statSync(path);

    if (!stat.isFile() || stat.size > maxBytes) throw new Error('Not a settings file');

    return JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, ''));
  } catch (error) {
    if (isMissing(error)) return undefined;

    throw new Error('Pi settings are unavailable.', { cause: error });
  }
};

// Pi keeps keys in these two, so they're read without following a link. Its other files hold none.
const KEY_FILES = new Set(['auth.json', 'models.json']);

/** JSON from one of Pi's files in its agent folder, or undefined when there's none. */
export const readPiJson = (path: string, maxBytes?: number): unknown =>
  KEY_FILES.has(basename(path))
    ? readOwnedJson(path, 'Pi credentials are unavailable.', maxBytes)
    : readSettingsJson(path, maxBytes);
