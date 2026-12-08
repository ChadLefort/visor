import { constants } from 'node:fs';
import type { Stats } from 'node:fs';
import { lstat, open, readlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import { isMissing } from '@visor/shared/fs-errors';
import { RequestError } from '@visor/shared/responses';
import { JsonObjectSchema } from '@visor/shared/wire';
import {
  applyEdits,
  findNodeAtLocation,
  modify,
  parse,
  parseTree,
  printParseErrorCode,
} from 'jsonc-parser';
import type { JSONPath, ParseError } from 'jsonc-parser';
import * as z from 'zod/mini';

import { CONFIG_FILE } from './machine-settings';
import { isLocalSetting } from './scope';

const LIMIT = 256 * 1024;
export const CONFIG_VERSION = 2;
const SECTIONS = new Set(['version', 'settings', 'appearance']);

const EMPTY_CONFIG = `{\n  "version": ${CONFIG_VERSION}\n}\n`;

export class ConfigFileError extends Error {
  constructor(
    message: string,
    readonly line?: number,
    readonly column?: number,
    readonly file?: string,
  ) {
    super(message);
  }
}

const position = (text: string, offset: number) => {
  const lines = text.slice(0, offset).split('\n');

  return { line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 };
};

export const problemAt = (text: string, path: JSONPath, message: string) => {
  const tree = parseTree(text);
  const node = tree && findNodeAtLocation(tree, path);
  const at = node?.parent?.type === 'property' ? node.parent.offset : (node?.offset ?? 0);
  const { line, column } = position(text, at);

  return new ConfigFileError(message, line, column);
};

const syntaxProblem = (text: string, { error, offset }: ParseError) => {
  const { line, column } = position(text, offset);

  const words = printParseErrorCode(error)
    .replaceAll(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();

  return new ConfigFileError(`${words[0]?.toUpperCase()}${words.slice(1)}.`, line, column);
};

export const parseSettingsJson = (text: string): unknown => {
  const errors: ParseError[] = [];
  const value: unknown = parse(text, errors, { allowTrailingComma: true });
  const [first] = errors;

  if (first) throw syntaxProblem(text, first);

  return value;
};

export type ConfigContents = {
  settings: Record<string, unknown>;
  appearance?: unknown;
};

export const parseConfig = (text: string): ConfigContents => {
  if (!text.trim()) return { settings: {} };

  const config = z.safeParse(JsonObjectSchema, parseSettingsJson(text));

  if (!config.success) throw problemAt(text, [], 'The file must hold one object.');

  const value = config.data;

  const unknown = Object.keys(value).find((key) => !SECTIONS.has(key));

  if (unknown) throw problemAt(text, [unknown], `"${unknown}" isn't a section Visor knows.`);

  const { version, settings = {}, appearance } = value;

  if (version !== undefined && version !== CONFIG_VERSION) {
    throw problemAt(text, ['version'], `Use version ${CONFIG_VERSION}.`);
  }

  const fields = z.safeParse(JsonObjectSchema, settings);

  if (!fields.success) throw problemAt(text, ['settings'], '"settings" must be an object.');

  const local = Object.keys(fields.data).find(isLocalSetting);

  if (local) {
    throw problemAt(
      text,
      ['settings', local],
      `"${local}" belongs to this machine, so it goes in local.json, not here.`,
    );
  }

  return { settings: fields.data, appearance };
};

const FORMATTING = { insertSpaces: true, tabSize: 2, eol: '\n' };

// jsonc-parser inserts a key added last before the trailing comment on the line above.
const editsFor = (text: string, path: JSONPath, value: unknown) => {
  const tree = parseTree(text);
  const nested = tree !== undefined && findNodeAtLocation(tree, path.slice(0, -1)) !== undefined;

  return modify(text, path, value, {
    formattingOptions: FORMATTING,
    ...(nested ? { getInsertionIndex: () => 0 } : {}),
  });
};

export const patchConfig = (
  text: string,
  section: 'settings' | 'appearance',
  before: Record<string, unknown>,
  after: Record<string, unknown>,
) =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => !Bun.deepEquals(before[key], after[key]))
    .reduce(
      (current, key) => applyEdits(current, editsFor(current, [section, key], after[key])),
      text.trim() ? text : EMPTY_CONFIG,
    );

const sameFile = (left: Stats, right: Stats) =>
  left.dev === right.dev &&
  left.ino === right.ino &&
  left.size === right.size &&
  left.mtimeMs === right.mtimeMs &&
  left.ctimeMs === right.ctimeMs;

// Allow a single symlink (e.g. GNU Stow) to an owner-only-writable file; 0644 in dotfiles is fine.
const configTarget = async (path: string, uid: number) => {
  const entry = await lstat(path);
  const target = entry.isSymbolicLink() ? resolve(dirname(path), await readlink(path)) : path;
  const file = entry.isSymbolicLink() ? await lstat(target) : entry;

  if (!file.isFile() || file.uid !== uid || (file.mode & 0o022) !== 0) {
    throw new ConfigFileError(
      'It must be a file you own that only you can change, or one link to such a file.',
    );
  }

  return { target, file };
};

export const readConfigFile = async (path: string, uid: number) => {
  const located = await configTarget(path, uid).catch(async (error: unknown) => {
    // Only a missing file is absent; a dangling symlink is a real problem.
    if (isMissing(error) && !(await lstat(path).catch(() => undefined))) return undefined;

    throw error;
  });

  if (!located) return undefined;

  const handle = await open(located.target, constants.O_RDONLY | constants.O_NOFOLLOW);

  try {
    const file = await handle.stat();

    if (file.dev !== located.file.dev || file.ino !== located.file.ino) {
      throw new ConfigFileError('It changed while Visor read it.');
    }

    if (file.size > LIMIT) throw new ConfigFileError('It is larger than 256 KB.');

    return { text: await handle.readFile('utf8'), file };
  } finally {
    await handle.close();
  }
};

// Write to the symlink target so stow links stay intact.
export const writeConfigFile = async (
  path: string,
  uid: number,
  text: string,
  expected?: Stats,
) => {
  if (Buffer.byteLength(text) > LIMIT) {
    throw new RequestError('invalid-request', 'Settings are too large.');
  }

  const located = await configTarget(path, uid).catch((error: unknown) => {
    if (isMissing(error) && !expected) return undefined;

    throw error;
  });

  if (expected && located && !sameFile(located.file, expected)) {
    throw new RequestError('settings-conflict', `${CONFIG_FILE} changed. Reload before saving.`);
  }

  await writeFileAtomic(located?.target ?? path, text, located ? located.file.mode & 0o777 : 0o600);
};
