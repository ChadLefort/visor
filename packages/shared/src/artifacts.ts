import * as z from 'zod/mini';

// Pages an agent makes for the owner to read: reports, reviews, diagrams and dashboards.

export const ARTIFACT_KINDS = ['html', 'markdown', 'svg', 'mermaid'] as const;

export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

export const ARTIFACT_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;

/** What the conversation shows; the content loads separately when an artifact opens. */
export const ArtifactSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  kind: z.enum(ARTIFACT_KINDS),
  /** The newest version first. */
  versions: z.array(z.number()),
  updatedAt: z.string(),
  bytes: z.number(),
});

export type ArtifactSummary = z.infer<typeof ArtifactSummarySchema>;

/** Where Visor serves its own copy of Mermaid, the pinned package's self-contained build, to diagrams. */
export const MERMAID_SCRIPT_PATH = '/api/artifacts/mermaid.min.js';

export const artifactPath = (ticketKey: string, id: string, version?: number) =>
  `/api/tickets/${encodeURIComponent(ticketKey)}/artifacts/${id}${version ? `?version=${version}` : ''}`;
