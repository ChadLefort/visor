import { isUtf8 } from 'node:buffer';
import { realpathSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import { MAX_FILE_CONTEXT_BYTES, MAX_FILE_MENTIONS } from '@visor/shared/code/file-mentions';
import type { FileMention } from '@visor/shared/code/file-mentions';
import { MAX_UPLOADS, TOO_MANY_UPLOADS, withFiles } from '@visor/shared/composer/uploads';
import { IMAGE_PROBLEMS, MAX_IMAGES } from '@visor/shared/images/attachments';
import { imageType } from '@visor/shared/images/local-images';

import { uploadFile } from '../backend/actions';
import type { ChatBackend } from '../backend/client';
import { isFile, pathOf } from '../images/pasted-paths';
import { readImage } from '../images/read-image';

export type Typed = { words: readonly string[]; piped: string };

type Upload = { name: string; file: Blob };

type Part = { text?: string; mention?: FileMention; image?: string; upload?: Upload };

const PIPED_NAME = 'piped.txt';
const TOO_LONG = `A message holds up to ${MAX_MESSAGE_LENGTH.toLocaleString('en-US')} characters. Pipe in the rest, or attach it with @path.`;

const hasWords = ({ words }: Typed) => words.some((word) => word.trim());

export const saysAnything = (typed: Typed) => Boolean(typed.piped.trim()) || hasWords(typed);

const pathIn = (folder: string | undefined, path: string) => {
  const inside = folder && relative(folder, path);

  return inside && !isAbsolute(inside) && inside !== '..' && !inside.startsWith(`..${sep}`)
    ? inside
    : undefined;
};

// oxlint-disable-next-line visor/comments -- how the server tells @file from its other @ mentions
// Only a word that names a file here is one. The server reads any other @ itself, like a model's.
const readWord = (word: string, folder: string | undefined): Part => {
  const named = word.startsWith('@') ? resolve(pathOf(word.slice(1))) : undefined;

  if (!named || !isFile(named)) return { text: word };

  const file = realpathSync(named);

  if (imageType(file)) return { image: file };

  const path = pathIn(folder, file);

  return folder && path
    ? { text: `@${path}`, mention: { folder, path } }
    : { upload: { name: basename(file), file: Bun.file(file) } };
};

const some = <T>(values: readonly (T | undefined)[]) =>
  values.filter((value): value is T => value !== undefined);

const textSize = async (file: Blob) => {
  if (file.size > MAX_FILE_CONTEXT_BYTES) return undefined;

  const bytes = await file.bytes();

  return isUtf8(bytes) && !bytes.includes(0) ? bytes.length : undefined;
};

// oxlint-disable-next-line visor/comments -- the server refuses a message whose files it can't include
// A file that isn't text, or that doesn't fit, stays in the message as its path for the agent to open.
const includedFiles = async (mentions: readonly FileMention[]) => {
  const files = [...new Map(mentions.map((mention) => [mention.path, mention])).values()];

  const sizes = await Promise.all(
    files.map(({ folder, path }) => textSize(Bun.file(join(folder, path)))),
  );

  let left = MAX_FILE_CONTEXT_BYTES;

  return files
    .filter((_, index) => {
      const size = sizes[index];

      if (size === undefined || size > left) return false;

      left -= size;

      return true;
    })
    .slice(0, MAX_FILE_MENTIONS);
};

// oxlint-disable-next-line visor/comments -- the server hands a whole message to a machine it names
// Beside a message, piped text goes in as a file, so an @ in a diff or a log is never read as a mention.
const pipedPart = (typed: Typed): Part => {
  const text = typed.piped.trim();

  if (!text) return {};

  return hasWords(typed) || text.length > MAX_MESSAGE_LENGTH
    ? { upload: { name: PIPED_NAME, file: new Blob([typed.piped]) } }
    : { text };
};

export const typedMessage = async (
  backend: ChatBackend,
  typed: Typed,
  folder: string | undefined,
) => {
  const parts = [pipedPart(typed), ...typed.words.map((word) => readWord(word, folder))];
  const images = some(parts.map(({ image }) => image));
  const uploads = some(parts.map(({ upload }) => upload));

  const text = some(parts.map((part) => part.text))
    .join(' ')
    .trim();

  if (images.length > MAX_IMAGES) throw new Error(IMAGE_PROBLEMS.count);

  if (uploads.length > MAX_UPLOADS) throw new Error(TOO_MANY_UPLOADS);

  if (text.length > MAX_MESSAGE_LENGTH) throw new Error(TOO_LONG);

  const [pictures, fileMentions] = await Promise.all([
    Promise.all(images.map(async (path) => readImage(await Bun.file(path).bytes()))),
    includedFiles(some(parts.map(({ mention }) => mention))),
  ]);

  const files = await Promise.all(uploads.map(({ name, file }) => uploadFile(backend, name, file)));
  const content = withFiles(text, files);

  if (content.length > MAX_MESSAGE_LENGTH) throw new Error(TOO_LONG);

  return { content, images: pictures, fileMentions };
};
