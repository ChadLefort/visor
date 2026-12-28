import * as z from 'zod/mini';

import { toolOutputText } from '../tools/tool-output';
import { ticketPath } from './ticket-path';

export const ARTIFACT_KINDS = ['html', 'markdown', 'svg', 'mermaid'] as const;

export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

export const ARTIFACT_KIND_LABELS: Record<ArtifactKind, string> = {
  html: 'Page',
  markdown: 'Document',
  svg: 'Image',
  mermaid: 'Diagram',
};

export const artifactNote = (kind: ArtifactKind, version = 1) =>
  version > 1 ? `${ARTIFACT_KIND_LABELS[kind]} · version ${version}` : ARTIFACT_KIND_LABELS[kind];

export const ARTIFACT_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;

export const ArtifactSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  kind: z.enum(ARTIFACT_KINDS),
  versions: z.array(z.number()),
  updatedAt: z.string(),
  bytes: z.number(),
});

export type ArtifactSummary = z.infer<typeof ArtifactSummarySchema>;

type SavedSummary = Pick<ArtifactSummary, 'title' | 'id' | 'versions'>;

export const savedArtifactSentence = ({ title, id, versions }: SavedSummary, inline = false) =>
  `Saved artifact "${title}" (id ${id}, version ${versions[0]})${inline ? ', shown inline' : ''}.`;

export const SAVED_ARTIFACT =
  /^Saved artifact "(.*)" \(id ([a-z0-9-]+), version (\d+)\)(, shown inline)?/;

export const savedArtifact = (output: string) => {
  const saved = SAVED_ARTIFACT.exec(toolOutputText(output));

  return saved?.[1] && saved[2]
    ? { title: saved[1], id: saved[2], version: Number(saved[3]), inline: Boolean(saved[4]) }
    : undefined;
};

export const MERMAID_SCRIPT_PATH = '/api/artifacts/mermaid.min.js';

export const artifactPath = (ticketKey: string, id: string, version?: number) =>
  `${ticketPath(ticketKey)}/artifacts/${id}${version ? `?version=${version}` : ''}`;

export const INLINE_ARTIFACT = {
  message: 'visorArtifact',
  startHeight: 200,
  maxHeight: 640,
  settleMs: 100,
} as const;

export const InlineReportSchema = z.object({
  [INLINE_ARTIFACT.message]: z.union([
    z.object({ height: z.number().check(z.positive()), wide: z.boolean() }),
    z.object({ back: z.number().check(z.positive()) }),
    z.object({ leave: z.literal(true) }),
  ]),
});

export const inlineArtifactPath = (ticketKey: string, id: string, version: number) =>
  `${artifactPath(ticketKey, id, version)}&inline=1`;

export const CLAUDE_ARTIFACT_HOST = 'claude.ai';
export const CLAUDE_ARTIFACT_ORIGIN = `https://${CLAUDE_ARTIFACT_HOST}`;
export const CLAUDE_ARTIFACT_ID_SOURCE = '[A-Za-z0-9][A-Za-z0-9_-]{0,127}';
export const CLAUDE_ARTIFACT_PATH_SOURCE = `(?:/code)?/artifact/(${CLAUDE_ARTIFACT_ID_SOURCE})`;

const CLAUDE_ARTIFACT_ID = new RegExp(`^${CLAUDE_ARTIFACT_ID_SOURCE}$`);
const CLAUDE_ARTIFACT_PATH = new RegExp(`^${CLAUDE_ARTIFACT_PATH_SOURCE}/?$`);

export const showsClaudeArtifact = (url: string, id: string) => {
  const parsed = URL.parse(url);

  return (
    parsed?.origin === CLAUDE_ARTIFACT_ORIGIN &&
    CLAUDE_ARTIFACT_PATH.exec(parsed.pathname)?.[1] === id
  );
};

export const claudeArtifactUrl = (id: string, kind: 'artifact' | 'code' = 'artifact') =>
  `${CLAUDE_ARTIFACT_ORIGIN}${kind === 'code' ? '/code' : ''}/artifact/${id}`;

export const ClaudeArtifactSchema = z
  .strictObject({
    id: z.string().check(z.regex(CLAUDE_ARTIFACT_ID)),
    title: z.string().check(z.minLength(1), z.maxLength(200)),
    url: z.string().check(z.minLength(1), z.maxLength(256)),
  })
  .check(
    z.refine(
      ({ id, url }) => url === claudeArtifactUrl(id) || url === claudeArtifactUrl(id, 'code'),
    ),
  );

export type ClaudeArtifact = z.infer<typeof ClaudeArtifactSchema>;
