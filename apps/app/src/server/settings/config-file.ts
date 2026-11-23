import { constants, type Stats } from 'node:fs';
import { lstat, open, readlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';
import { RequestError } from '@visor/shared/responses';
import {
  applyEdits,
  findNodeAtLocation,
  type JSONPath,
  modify,
  parse,
  type ParseError,
  parseTree,
  printParseErrorCode,
} from 'jsonc-parser';

import { writeFileAtomic } from '@/server/files/write-atomic';

import { isLocalSetting } from './scope';

const LIMIT = 256 * 1024;
const VERSION = 2;
const SECTIONS = new Set(['version', 'settings', 'appearance']);

const EMPTY_CONFIG = `{\n  "version": ${VERSION}\n}\n`;

/**
 * A problem with a settings file, at the line and column it starts when it has one. `file` is set
 * when it isn't config.json. It never holds the file's text.
 */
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

/** A problem at the value `path` names, or at the start of the file when it isn't there. */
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
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();

  return new ConfigFileError(`${words[0]?.toUpperCase()}${words.slice(1)}.`, line, column);
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A settings file's JSON, or the problem at the line where it stops reading. */
export const parseSettingsJson = (text: string): unknown => {
  const errors: ParseError[] = [];
  const value: unknown = parse(text, errors, { allowTrailingComma: true });
  const [first] = errors;

  if (first) throw syntaxProblem(text, first);

  return value;
};

export type ConfigContents = {
  version?: number;
  settings: Record<string, unknown>;
  appearance?: unknown;
};

/** Reads config.json's JSONC. Empty text is a file that isn't there yet. */
export const parseConfig = (text: string): ConfigContents => {
  if (!text.trim()) return { settings: {} };

  const value = parseSettingsJson(text);

  if (!isObject(value)) throw problemAt(text, [], 'The file must hold one object.');

  const unknown = Object.keys(value).find((key) => !SECTIONS.has(key));

  if (unknown) throw problemAt(text, [unknown], `"${unknown}" isn't a section Visor knows.`);

  const { version, settings = {}, appearance } = value;

  if (version !== undefined && version !== 1 && version !== VERSION)
    throw problemAt(text, ['version'], `Use version ${VERSION}.`);

  if (!isObject(settings)) throw problemAt(text, ['settings'], '"settings" must be an object.');

  if (version !== 1) {
    const local = Object.keys(settings).find(isLocalSetting);

    if (local)
      throw problemAt(
        text,
        ['settings', local],
        `"${local}" belongs to this machine, so it goes in local.json, not here.`,
      );
  }

  return { ...(typeof version === 'number' ? { version } : {}), settings, appearance };
};

const FORMATTING = { insertSpaces: true, tabSize: 2, eol: '\n' };

// A new key goes first in its section: jsonc-parser puts one added last before the comment that
// ends the line above. A new section goes last, after whatever the owner wrote.
const editsFor = (text: string, path: JSONPath, value: unknown) => {
  const tree = parseTree(text);
  const nested = tree !== undefined && findNodeAtLocation(tree, path.slice(0, -1)) !== undefined;

  return modify(text, path, value, {
    formattingOptions: FORMATTING,
    ...(nested ? { getInsertionIndex: () => 0 } : {}),
  });
};

/**
 * Changes only the keys of `section` whose values differ between `before` and `after`, so the
 * owner's comments, order and other keys stay as they wrote them. A key `after` lacks is removed.
 */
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

/** Whether a file is the one an earlier read saw. */
const sameFile = (left: Stats, right: Stats) =>
  left.dev === right.dev &&
  left.ino === right.ino &&
  left.size === right.size &&
  left.mtimeMs === right.mtimeMs &&
  left.ctimeMs === right.ctimeMs;

/**
 * The file config.json is: itself, or the one regular file a single link points at, as GNU Stow
 * makes. Either must be the owner's and not writable by anyone else; a dotfiles repo's 0644 is fine.
 */
const configTarget = async (path: string, uid: number) => {
  const entry = await lstat(path);
  const target = entry.isSymbolicLink() ? resolve(dirname(path), await readlink(path)) : path;
  const file = entry.isSymbolicLink() ? await lstat(target) : entry;

  if (!file.isFile() || file.uid !== uid || (file.mode & 0o022) !== 0)
    throw new ConfigFileError(
      'It must be a file you own that only you can change, or one link to such a file.',
    );

  return { target, file };
};

/** The file's text and identity, or nothing when there's no config.json. */
export const readConfigFile = async (path: string, uid: number) => {
  const located = await configTarget(path, uid).catch(async (error: unknown) => {
    // Only a missing config.json is none; a link to a file that's gone is a problem to show.
    if (isMissing(error) && !(await lstat(path).catch(() => undefined))) return undefined;

    throw error;
  });

  if (!located) return undefined;

  const handle = await open(located.target, constants.O_RDONLY | constants.O_NOFOLLOW);

  try {
    const file = await handle.stat();

    if (file.dev !== located.file.dev || file.ino !== located.file.ino)
      throw new ConfigFileError('It changed while Visor read it.');

    if (file.size > LIMIT) throw new ConfigFileError('It is larger than 256 KB.');

    return { text: await handle.readFile('utf8'), file };
  } finally {
    await handle.close();
  }
};

/**
 * Writes beside the file config.json is and renames onto it, so a stow link stays a link and the
 * dotfiles repo shows the change. `expected` is the file a read saw; anything since is a conflict.
 */
export const writeConfigFile = async (
  path: string,
  uid: number,
  text: string,
  expected?: Stats,
) => {
  if (Buffer.byteLength(text) > LIMIT)
    throw new RequestError('invalid-request', 'Settings are too large.');

  const located = await configTarget(path, uid).catch((error: unknown) => {
    if (isMissing(error) && !expected) return undefined;

    throw error;
  });

  if (expected && located && !sameFile(located.file, expected))
    throw new RequestError('settings-conflict', 'config.json changed. Reload before saving.');

  await writeFileAtomic(located?.target ?? path, text, located ? located.file.mode & 0o777 : 0o600);
};
