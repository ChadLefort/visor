import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Context } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import type { ArtifactKind } from '@visor/shared/artifacts';
import { codeImageType } from '@visor/shared/images/local-images';

import type { SandboxRule } from '@/server/sandbox/rules';
import { conversationEnvironment } from '@/server/sandbox/tools';

type Options = { api: ToolExecutionApi; context: Context; rules: readonly SandboxRule[] };

type Source = { kind: ArtifactKind; content?: string; path?: string };

const SOURCE = /\b(src\s*=\s*)(["'])([^"']+)\2/gi;

// A picture a `src` names on this machine, relative to the page's folder, or nothing for a web address.
const localImage = (ref: string, folder: string) => {
  const file = ref.startsWith('file:');

  if (!file && (/^[a-z][a-z\d+.-]*:/i.test(ref) || ref.startsWith('//'))) return undefined;

  try {
    const path = file ? fileURLToPath(ref) : resolve(folder, decodeURI(ref));
    const type = codeImageType(path);

    return type ? { ref, path, type } : undefined;
  } catch {
    // Invalid file references cannot supply an image attachment.
    return undefined;
  }
};

const dataUrl = async (path: string, type: string, { api, context, rules }: Options) => {
  const env = await conversationEnvironment({ api, context, rules });
  const file = await env.readBinaryFile(path, context);

  if (!file.ok) return undefined;

  return `data:${type};base64,${Buffer.from(file.value).toString('base64')}`;
};

// Base64 never holds a quote, so the data URL fits any attribute or script string the src was in.
const embedImages = async (html: string, folder: string, options: Options) => {
  const refs = new Set([...html.matchAll(SOURCE)].map((match) => match[3] ?? ''));
  const images = [...refs].flatMap((ref) => localImage(ref, folder) ?? []);

  const embedded = new Map(
    await Promise.all(
      images.map(
        async (image) => [image.ref, await dataUrl(image.path, image.type, options)] as const,
      ),
    ),
  );

  return {
    content: html.replace(SOURCE, (match, attribute: string, quote: string, ref: string) => {
      const url = embedded.get(ref);

      return url ? `${attribute}${quote}${url}${quote}` : match;
    }),
    missing: images.filter((image) => !embedded.get(image.ref)).map((image) => image.ref),
  };
};

const readSource = async (path: string, { api, context, rules }: Options) => {
  const env = await conversationEnvironment({ api, context, rules });

  const resolved = await env.absolutePath(path, context);
  const file = resolved.ok ? await env.readTextFile(resolved.value, context) : resolved;

  if (!resolved.ok) throw resolved.error;

  if (!file.ok) {
    if (file.error.code === 'not_found') throw new Error(`Couldn't read ${path}.`);

    throw file.error;
  }

  if (!file.value) throw new Error(`${path} is empty.`);

  return { content: file.value, folder: dirname(resolved.value) };
};

const BOTH = 'Pass the artifact as content or as the path of a file, not both.';

/**
 * What an artifact shows: its content or the file at its path. An HTML page's `src` attributes that
 * name pictures on disk, relative to its file or the working folder, are embedded as data URLs.
 */
export const artifactSource = async ({ kind, content, path }: Source, options: Options) => {
  if (content !== undefined && path !== undefined) throw new Error(BOTH);

  const source =
    path === undefined
      ? { content: content ?? '', folder: options.api.env?.cwd }
      : await readSource(path, options);

  if (!source.content) throw new Error('Pass the artifact as content or as the path of a file.');

  if (kind !== 'html' || !source.folder) return { content: source.content, missing: [] };

  return embedImages(source.content, source.folder, options);
};
