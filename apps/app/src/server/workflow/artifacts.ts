import type { Context } from '@earendil-works/chord/context';
import { StringEnum } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';
import type { ConversationId, DocumentReader, Tx } from '@earendil-works/pi-durable';
import { obj, opt, str } from '@earendil-works/pi-schema';
import { ONE_DARK } from '@visor/shared/appearance/themes';
import {
  ARTIFACT_ID,
  ARTIFACT_KINDS,
  MERMAID_SCRIPT_PATH,
  savedArtifactSentence,
} from '@visor/shared/chats/artifacts';
import type { ArtifactKind } from '@visor/shared/chats/artifacts';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';

import type { Confinement } from '~/server/files/confinement';

import { artifactSource } from './artifact-files';
import { ArtifactsDoc, ArtifactVersionDoc, readOwner } from './documents';

const slug = (title: string) =>
  title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, 60) || 'artifact';

type ArtifactArgs = { title: string; kind: ArtifactKind; id?: string };

const saveVersion = async (
  tx: Tx,
  owner: ConversationId,
  args: ArtifactArgs,
  { content, bytes }: { content: string; bytes: number },
) => {
  const artifacts = await tx.doc(ArtifactsDoc, owner);
  const id = args.id ?? slug(args.title);
  const existing = artifacts.items.find((item) => item.id === id);
  const version = (existing?.versions[0] ?? 0) + 1;
  const versions = [version, ...(existing?.versions ?? [])];

  (await tx.doc(ArtifactVersionDoc, owner, `${id}@${version}`, content)).content = content;

  const summary = {
    id,
    title: args.title,
    kind: args.kind,
    versions,
    updatedAt: new Date().toISOString(),
    bytes,
  };

  artifacts.items = [summary, ...artifacts.items.filter((item) => item.id !== id)];

  return summary;
};

export const createArtifactTool = (confinement: Confinement) =>
  defineTool({
    ...toolRegistration('create_artifact'),
    description:
      'Create or update a page the owner can open from the conversation and view full screen. Kinds: `html` (a complete HTML document), `markdown`, `svg`, or `mermaid` (diagram source). Pass `content`, or the `path` of a file you wrote, which suits large pages. There is no size limit. In HTML, `src` attributes naming pictures on disk, relative to the file or your working directory, are embedded, so save screenshots beside the page and reference them. HTML can load scripts, styles, fonts, images and media from any https address, like a CDN, and fetch from or open WebSockets to https servers. It runs on a sandboxed origin without cookies or localStorage. Give HTML a `<meta name="viewport" content="width=device-width, initial-scale=1">` so it reads well on phones. Pass the same `id` to publish a new version.',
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
    }),
    replay: 'safe',
    execute: async (args, api, context) => {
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
              `${savedArtifactSentence(saved)} The owner can open it from the conversation.`,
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

  const content = (await read.snapshot(ArtifactVersionDoc, conversation, key, context))?.content;

  return content === undefined ? undefined : { kind: summary.kind, title: summary.title, content };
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

  return removed.length > 0;
};

const WEB = 'https: data: blob:';

// The page runs on an opaque origin: no cookies, no Visor API, no navigating the app. It may load
// anything from the web and talk to https servers, which never carries the owner's session. Frame
// ancestors are checked all the way up, so the instances whose installed app shows this one inside
// it may frame it too.
const artifactPolicy = (instances: readonly string[], scripts?: string) =>
  [
    "default-src 'none'",
    `script-src ${scripts ? `${scripts} ` : ''}'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' ${WEB}`,
    `style-src 'unsafe-inline' ${WEB}`,
    `font-src ${WEB}`,
    `img-src ${WEB}`,
    `media-src ${WEB}`,
    'connect-src https: wss: data: blob:',
    `worker-src ${WEB}`,
    `frame-src ${WEB}`,
    "form-action 'none'",
    "base-uri 'none'",
    `frame-ancestors ${["'self'", ...instances].join(' ')}`,
    'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads',
  ].join('; ');

type Body = { body: string; type: string; scripts?: string };

const artifactHeaders = (
  { type, scripts }: Pick<Body, 'type' | 'scripts'>,
  instances: readonly string[],
) => ({
  'Content-Type': type,
  'Content-Security-Policy': artifactPolicy(instances, scripts),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
});

// oxlint-disable-next-line visor/comments -- Mermaid's own behavior on a failed run
// Mermaid empties the source while it draws, so a page whose Mermaid fails puts the source back
// in the theme's text with a line saying why, rather than leaving the browser's black on dark.
const mermaidPage = (title: string, source: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${Bun.escapeHTML(title)}</title>
<style>body{box-sizing:border-box;margin:0;min-height:100vh;padding:24px;display:grid;place-items:center;background:${ONE_DARK.bg};color:${ONE_DARK.text};font-family:system-ui,sans-serif}.mermaid{margin:0}.failed{place-content:center}.failed .mermaid{white-space:pre-wrap;font:14px/1.5 ui-monospace,Menlo,monospace}.problem{margin:0 0 24px;color:${ONE_DARK.red}}</style>
</head>
<body>
<pre class="mermaid">${Bun.escapeHTML(source)}</pre>
<script src="${MERMAID_SCRIPT_PATH}"></script>
<script>
const diagram = document.querySelector('.mermaid');
const source = diagram.textContent;
const fail = (reason) => {
  const problem = document.createElement('p');
  problem.className = 'problem';
  problem.textContent = "Visor couldn't draw this diagram: " + reason.split('\\n')[0].replace(/:$/, '.');
  diagram.textContent = source;
  document.body.classList.add('failed');
  diagram.before(problem);
};
if (typeof mermaid === 'undefined') fail("Mermaid didn't load.");
else {
  mermaid.initialize({ startOnLoad: false, theme: 'dark' });
  mermaid.run({ nodes: [diagram] }).catch((error) => fail(error?.message ?? String(error)));
}
</script>
</body>
</html>`;

const BODIES: Record<ArtifactKind, (title: string, content: string) => Body> = {
  html: (_title, content) => ({ body: content, type: 'text/html; charset=utf-8' }),
  svg: (_title, content) => ({ body: content, type: 'image/svg+xml; charset=utf-8' }),
  // `'self'` is Visor's address, though the page's origin is opaque: its own copy of Mermaid.
  mermaid: (title, content) => ({
    body: mermaidPage(title, content),
    type: 'text/html; charset=utf-8',
    scripts: "'self'",
  }),
  markdown: (_title, content) => ({ body: content, type: 'text/markdown; charset=utf-8' }),
};

export const artifactResponse = (
  artifact: { kind: ArtifactKind; title: string; content: string },
  instances: readonly string[],
) => {
  const page = BODIES[artifact.kind](artifact.title, artifact.content);

  return new Response(page.body, {
    headers: {
      ...artifactHeaders(page, instances),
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
