import type { Context } from '@earendil-works/chord/context';
import { StringEnum } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';
import type { ConversationId, DocumentReader, Tx } from '@earendil-works/pi-durable';
import { bool, obj, opt, str } from '@earendil-works/pi-schema';
import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import type { Appearance } from '@visor/shared/appearance/themes';
import {
  ARTIFACT_ID,
  ARTIFACT_KINDS,
  INLINE_ARTIFACT,
  savedArtifactSentence,
} from '@visor/shared/chats/artifacts';
import type { ArtifactKind } from '@visor/shared/chats/artifacts';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';

import type { Confinement } from '~/server/files/confinement';

import { artifactSource } from './artifact-files';
import { diagramPage } from './diagram-page';
import { ArtifactsDoc, ArtifactVersionDoc, readOwner } from './documents';
import { INLINE_LIBRARIES, INLINE_REACH, inlineImage, inlinePage } from './inline-artifacts';
import type { ArtifactReach } from './inline-artifacts';

const slug = (title: string) => {
  const kept = title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '');

  return !kept || /(?![a-z])\p{L}/iu.test(title)
    ? `${kept.slice(0, 46) || 'page'}-${Bun.hash(title).toString(36)}`
    : kept.slice(0, 60);
};

type ArtifactArgs = { title: string; kind: ArtifactKind; id?: string };

const saveVersion = async (
  tx: Tx,
  owner: ConversationId,
  args: ArtifactArgs,
  { content, bytes }: { content: string; bytes: number },
) => {
  const artifacts = await tx.doc(ArtifactsDoc, owner);
  const title = args.title.trim().replaceAll(/\s+/g, ' ');

  if (!title) throw new Error('Give the artifact a title.');

  const id = args.id ?? slug(title);
  const existing = artifacts.items.find((item) => item.id === id);
  const version = Math.max(existing?.versions[0] ?? 0, artifacts.deleted?.[id] ?? 0) + 1;
  const versions = [version, ...(existing?.versions ?? [])];

  Object.assign(await tx.doc(ArtifactVersionDoc, owner, `${id}@${version}`, content), {
    content,
    kind: args.kind,
  });

  const summary = {
    id,
    title,
    kind: args.kind,
    versions,
    updatedAt: new Date().toISOString(),
    bytes,
  };

  artifacts.items = [summary, ...artifacts.items.filter((item) => item.id !== id)];

  return summary;
};

const PAGES =
  'Create or update a page the owner can open from the conversation and view full screen. Kinds: `html` (a complete HTML document), `markdown`, `svg`, or `mermaid` (diagram source). Pass `content`, or the `path` of a file you wrote, which suits large pages. There is no size limit. In HTML, `src` attributes naming pictures on disk, relative to the file or your working directory, are embedded, so save screenshots beside the page and reference them. HTML can load scripts, styles, fonts, images and media from any https address, like a CDN, and fetch from or open WebSockets to https servers. It runs on a sandboxed origin without cookies or localStorage. Give HTML a `<meta name="viewport" content="width=device-width, initial-scale=1">` so it reads well on phones. Pass the same `id` to publish a new version.';

const INLINE_PAGES = `Set \`inline\` to show the page right in the chat, which suits something small the owner should see while reading, like a chart or a small interactive demo. An inline page is as wide as the chat (about 320px on a phone) and as tall as its content, so lay it out to flow, not with 100vh or fixed positions. The chat may be light or dark, so set \`color-scheme: light dark\` and pick colors for both. Draw an SVG chart at the page's real width and redraw it on resize, since one scaled to fit a phone has labels too small to read. Anything past ${INLINE_ARTIFACT.maxHeight}px is cut off until the owner opens it. It loads by itself, so until it's opened the only address it reaches is ${INLINE_LIBRARIES}, for scripts, styles and fonts. Put its data in the page.`;

export const createArtifactTool = (confinement: Confinement) =>
  defineTool({
    ...toolRegistration('create_artifact'),
    description: `${PAGES} ${INLINE_PAGES}`,
    parameters: obj({
      title: str({ minLength: 1, maxLength: 120 }),
      kind: StringEnum(ARTIFACT_KINDS),
      content: opt(str({ minLength: 1 })),
      path: opt(
        str({
          minLength: 1,
          maxLength: 4096,
          description: 'A file to publish instead of content.',
        }),
      ),
      id: opt(str({ pattern: ARTIFACT_ID.source })),
      inline: opt(
        bool({ description: 'Show it in the chat itself instead of as a card. Not for markdown.' }),
      ),
    }),
    replay: 'safe',
    execute: async (args, api, context) => {
      if (args.inline && args.kind === 'markdown') {
        throw new Error('Write Markdown in your reply instead, or leave out inline.');
      }

      const { content, missing } = await artifactSource(args, { api, context, confinement });
      const bytes = Buffer.byteLength(content);
      const owner = await readOwner(api, api.conversationId, context);

      const saved = await api.commit(
        (tx) => saveVersion(tx, owner, args, { content, bytes }),
        context,
      );

      return {
        output: [
          {
            type: 'text',
            text: [
              `${savedArtifactSentence(saved, args.inline)} The owner ${args.inline ? 'sees it in the chat' : 'can open it from the conversation'}.`,
              missing.length > 0 &&
                `These images weren't found, so they stay as written: ${missing.join(', ')}.`,
            ]
              .filter(Boolean)
              .join(' '),
          },
        ],
        details: { id: saved.id, title: saved.title, kind: saved.kind, version: saved.versions[0] },
      };
    },
  });

export const readArtifact = async (
  read: DocumentReader,
  conversation: ConversationId,
  id: string,
  version: number | undefined,
  context: Context,
) => {
  const summary = (await read.snapshot(ArtifactsDoc, conversation, context))?.items.find(
    (item) => item.id === id,
  );

  const chosen = version ?? summary?.versions[0];

  if (!summary || !chosen || !summary.versions.includes(chosen)) return undefined;

  const key = `${id}@${chosen}`;

  const saved = await read.snapshot(ArtifactVersionDoc, conversation, key, context);

  return saved && { kind: summary.kind, title: summary.title, ...saved };
};

const forget = async (tx: Tx, conversation: ConversationId, id: string, versions: number[]) => {
  for (const version of versions) {
    await tx.retireDoc(ArtifactVersionDoc, conversation, `${id}@${version}`);
  }
};

export const removeArtifacts = async (tx: Tx, conversation: ConversationId, id?: string) => {
  const artifacts = await tx.doc(ArtifactsDoc, conversation);
  const removed = artifacts.items.filter((item) => id === undefined || item.id === id);

  for (const item of removed) await forget(tx, conversation, item.id, item.versions);

  artifacts.items = artifacts.items.filter((item) => !removed.includes(item));
  artifacts.deleted = {
    ...artifacts.deleted,
    ...Object.fromEntries(removed.map(({ id: gone, versions }) => [gone, versions[0] ?? 0])),
  };

  return removed.length > 0;
};

const WEB = 'https: data: blob:';

const OPENED_REACH: ArtifactReach = {
  code: WEB,
  media: WEB,
  connect: 'https: wss: data: blob:',
  frames: WEB,
  sandbox: 'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads',
};

// The page runs on an opaque origin: no cookies, no Visor API, no navigating the app. It may load
// anything from the web and talk to https servers, which never carries the owner's session. Frame
// ancestors are checked all the way up, so the instances whose installed app shows this one inside
// it may frame it too.
const artifactPolicy = (reach: ArtifactReach, instances: readonly string[], scripts?: string) =>
  [
    "default-src 'none'",
    `script-src ${scripts ? `${scripts} ` : ''}'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' ${reach.code}`,
    `style-src 'unsafe-inline' ${reach.code}`,
    `font-src ${reach.code}`,
    `img-src ${reach.media}`,
    `media-src ${reach.media}`,
    `connect-src ${reach.connect}`,
    `worker-src ${reach.code}`,
    `frame-src ${reach.frames}`,
    "form-action 'none'",
    "base-uri 'none'",
    `frame-ancestors ${["'self'", ...instances].join(' ')}`,
    `sandbox ${reach.sandbox}`,
  ].join('; ');

type Body = { body: string; type: string; scripts?: string };

const artifactHeaders = (
  { type, scripts }: Pick<Body, 'type' | 'scripts'>,
  instances: readonly string[],
  reach = OPENED_REACH,
) => ({
  'Content-Type': type,
  'Content-Security-Policy': artifactPolicy(reach, instances, scripts),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
});

type Shown = { appearance: Appearance; inline: boolean };

const htmlBody = (body: string): Body => ({ body, type: 'text/html; charset=utf-8' });

// oxlint-disable-next-line visor/comments -- how browsers read an SVG file
// An SVG file needs its namespace, which models leave out as HTML doesn't.
const withNamespace = (svg: string) =>
  svg.replace(/<svg\b(?![^>]*\sxmlns=)/i, '<svg xmlns="http://www.w3.org/2000/svg"');

const BODIES: Record<ArtifactKind, (title: string, content: string, shown: Shown) => Body> = {
  html: (_title, content) => htmlBody(content),
  svg: (title, content, { inline }) => {
    const svg = withNamespace(content);

    return inline
      ? htmlBody(inlineImage(title, svg))
      : { body: svg, type: 'image/svg+xml; charset=utf-8' };
  },
  // `'self'` is Visor's address, though the page's origin is opaque: its own copy of Mermaid.
  mermaid: (title, content, shown) => ({
    ...htmlBody(diagramPage(title, content, shown)),
    scripts: "'self'",
  }),
  markdown: (_title, content) => ({ body: content, type: 'text/markdown; charset=utf-8' }),
};

type ArtifactOptions = Partial<Shown> & { instances?: readonly string[] };

export const artifactResponse = (
  { kind, title, content }: { kind: ArtifactKind; title: string; content: string },
  { instances = [], appearance = DEFAULT_APPEARANCE, inline = false }: ArtifactOptions = {},
) => {
  const page = BODIES[kind](title, content, { appearance, inline });

  return new Response(inline ? inlinePage(page.body) : page.body, {
    headers: {
      ...artifactHeaders(page, instances, inline ? INLINE_REACH : OPENED_REACH),
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'private, no-store',
    },
  });
};

let mermaidScript: Promise<string> | undefined;

const loadMermaidScript = () =>
  (mermaidScript ??= import('mermaid/dist/mermaid.min.js', { with: { type: 'text' } }).then(
    (module) => module.default,
  ));

/**
 * Mermaid for diagrams, built into Visor, under the artifacts' own rules. Public: a diagram's
 * opaque origin carries no session, and `same-origin` would refuse it.
 */
export const mermaidScriptResponse = async () =>
  new Response(await loadMermaidScript(), {
    headers: {
      ...artifactHeaders({ type: 'text/javascript; charset=utf-8' }, []),
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Cache-Control': 'public, max-age=3600',
    },
  });
