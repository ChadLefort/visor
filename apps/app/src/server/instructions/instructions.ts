import { constants } from 'node:fs';
import { access, lstat, readFile, readlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { defineExtension, section } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import {
  INSTRUCTIONS_LIMIT,
  INSTRUCTIONS_NAMES,
  InstructionsChangeSchema,
} from '@visor/shared/agents/instructions';
import type { InstructionsFile, InstructionsName } from '@visor/shared/agents/instructions';
import { errorCode, isMissing } from '@visor/shared/fs-errors';
import { parseRequest, RequestError } from '@visor/shared/responses';

const logger = getLogger(['visor', 'instructions']);

export const parseInstructionsChange = (input: unknown) =>
  parseRequest(
    InstructionsChangeSchema,
    input,
    `Provide the instructions as text, up to ${INSTRUCTIONS_LIMIT.toLocaleString('en-US')} characters.`,
  );

const PREFACE =
  "The owner's own instructions for every conversation. Where they disagree with something more specific, the specific one wins: the repository's AGENTS.md, this conversation's instructions, or what the owner says here.";

const readText = async (path: string) => {
  try {
    return { state: 'ready' as const, text: await readFile(path, 'utf8') };
  } catch (error) {
    return { state: isMissing(error) ? ('missing' as const) : ('unreadable' as const), text: '' };
  }
};

export const linkTarget = async (path: string) => {
  try {
    if ((await lstat(path)).isSymbolicLink()) return resolve(dirname(path), await readlink(path));
  } catch (error) {
    // A file that isn't there yet has no link; anything else is worth knowing about.
    if (!isMissing(error)) logger.warn('Instructions link could not be read: {error}', { error });
  }

  return undefined;
};

export const canWrite = (path: string) =>
  access(path, constants.W_OK).then(
    () => true,
    () => false,
  );

const saveFailure = (error: unknown) => {
  const code = errorCode(error);

  if (code === 'ENOENT') return "its directory doesn't exist";

  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return "Visor doesn't have permission to write it";
  }

  return error instanceof Error ? error.message : 'the write failed';
};

// oxlint-disable-next-line visor/comments
/**
 * The owner's AGENTS.md in `directory`, which every conversation reads. It can link to Pi in the
 * terminal's copy or a dotfiles one; saving writes through the link to its target, so the link stays
 * a link.
 */
export const createInstructions = (directory: string) => {
  const read = async (name: InstructionsName): Promise<InstructionsFile> => {
    const path = join(directory, name);
    const [target, { state, text }] = await Promise.all([linkTarget(path), readText(path)]);

    return {
      name,
      path,
      ...(target ? { target } : {}),
      state,
      text,
      // oxlint-disable-next-line visor/comments
      // A first save creates the file in its directory, or in the directory the link points into.
      writable: await canWrite(state === 'missing' ? dirname(target ?? path) : path),
    };
  };

  return {
    read,
    readAll: () => Promise.all(INSTRUCTIONS_NAMES.map(read)),
    text: async (name: InstructionsName) => (await readText(join(directory, name))).text.trim(),
    save: async (name: InstructionsName, text: string) => {
      const path = join(directory, name);

      try {
        await writeFile(path, text);
      } catch (error) {
        throw new RequestError(
          'invalid-request',
          `Couldn't save ${(await linkTarget(path)) ?? path}: ${saveFailure(error)}.`,
        );
      }

      return read(name);
    },
  };
};

export type Instructions = ReturnType<typeof createInstructions>;

// Read each turn, so a save reaches the next reply. Missing or empty, there's no section.
export const createInstructionsExtension = (instructions: Instructions) =>
  defineExtension({
    name: 'durable.instructions',
    sections: [
      section('global_instructions', async () => {
        const text = await instructions.text('AGENTS.md');

        return text ? `${PREFACE}\n\n${text}` : undefined;
      }),
    ],
  });
