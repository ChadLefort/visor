import { extname } from 'node:path';

import { StringEnum } from '@earendil-works/pi-ai';
import { defineExtension, defineTool, section } from '@earendil-works/pi-durable';
import { obj, opt, str } from '@earendil-works/pi-schema';
import { CLAUDE_ARTIFACT_ID_SOURCE } from '@visor/shared/chats/artifacts';
import type { ClaudeArtifact } from '@visor/shared/chats/artifacts';
import { TOOL_NAMES, toolRegistration } from '@visor/shared/tools/tool-catalog';

import type { Confinement } from '~/server/files/confinement';
import { sandboxedConversation } from '~/server/sandbox/tools';
import { artifactSource } from '~/server/workflow/artifact-files';
import { readOwnedItem, readOwner } from '~/server/workflow/documents';

import { isClaudeArtifactProvider } from './availability';
import { CLAUDE_ARTIFACT_KINDS } from './cli';
import type { ClaudeArtifactKind, PublishClaudeArtifactInput } from './cli';
import { recordClaudeArtifact } from './documents';

const MAX_ARTIFACT_BYTES = 16 * 1024 * 1024;

export type ClaudeArtifactDependencies = {
  confinement: Confinement;
  publish: (input: PublishClaudeArtifactInput) => Promise<ClaudeArtifact>;
  signedIn: () => Promise<boolean>;
};

const inferKind = (path: string | undefined): ClaudeArtifactKind => {
  const extension = path ? extname(path).toLowerCase() : '';

  if (extension === '.md' || extension === '.markdown') return 'markdown';

  if (extension === '.svg') return 'svg';

  return 'html';
};

const DESCRIPTION =
  "Create or update a hosted claude.ai artifact through the signed-in Claude Code CLI. Each call uses the owner's Claude subscription, so only call it when they want a claude.ai artifact (use create_artifact for local Visor artifacts) and never repeat a failed call without asking. Pass `content` or `path` to publish prepared HTML, Markdown or SVG (in HTML, relative local image `src` references are embedded), or pass `instructions` to have Claude Code generate or modify one. Pass `artifactId` to update an existing claude.ai artifact in place.";

const PARAMETERS = obj({
  title: str({ minLength: 1, maxLength: 120, description: 'Short artifact title.' }),
  kind: opt(
    StringEnum(CLAUDE_ARTIFACT_KINDS, {
      description: 'Content format. Inferred from `path`, or `html` when omitted.',
    }),
  ),
  content: opt(str({ minLength: 1, description: 'Artifact source to publish.' })),
  path: opt(
    str({
      minLength: 1,
      maxLength: 4096,
      description: 'Path of a local file to publish instead of `content`.',
    }),
  ),
  instructions: opt(
    str({
      minLength: 1,
      maxLength: 32_000,
      description: 'Instructions to author an artifact from scratch or adapt supplied source.',
    }),
  ),
  artifactId: opt(
    str({
      pattern: `^${CLAUDE_ARTIFACT_ID_SOURCE}$`,
      description: 'Existing claude.ai artifact id to update in place.',
    }),
  ),
});

const publishedText = (
  artifact: ClaudeArtifact,
  requestedId: string | undefined,
  missing: readonly string[],
) => {
  const summary =
    requestedId === undefined
      ? `Published Claude artifact "${artifact.title}" at ${artifact.url}.`
      : artifact.id === requestedId
        ? `Updated Claude artifact "${artifact.title}" at ${artifact.url}.`
        : `Published a new Claude artifact "${artifact.title}" at ${artifact.url} instead of updating "${requestedId}" in place.`;

  return [
    summary,
    artifact.id !== requestedId &&
      'Only the owner can open it until they press Share at the top of the page.',
    'The owner already sees its card above your reply.',
    missing.length > 0 &&
      `These images weren't found, so they stay as written: ${missing.join(', ')}.`,
  ]
    .filter(Boolean)
    .join(' ');
};

const claudeArtifactTool = ({ confinement, publish }: ClaudeArtifactDependencies) =>
  defineTool({
    ...toolRegistration('claude_artifact'),
    callers: ['model'],
    description: DESCRIPTION,
    parameters: PARAMETERS,
    execute: async (args, api, context) => {
      if (await sandboxedConversation(api, context)) {
        throw new Error(
          "A sandboxed chat can't publish claude.ai artifacts. Use create_artifact for local Visor artifacts.",
        );
      }

      const kind = args.kind ?? inferKind(args.path);
      const hasSource = args.content !== undefined || args.path !== undefined;
      const instructions = args.instructions?.trim() || undefined;

      if (!hasSource && !instructions) {
        throw new Error('Pass content, path, or instructions to publish a Claude artifact.');
      }

      const source = hasSource
        ? await artifactSource(
            { kind, content: args.content, path: args.path },
            { api, context, confinement },
          )
        : undefined;

      if (source && Buffer.byteLength(source.content) > MAX_ARTIFACT_BYTES) {
        throw new Error('Claude artifacts must be 16 MB or smaller.');
      }

      const artifact = await publish({
        title: args.title,
        kind,
        ...(source ? { content: source.content } : {}),
        ...(instructions ? { instructions } : {}),
        ...(args.artifactId ? { artifactId: args.artifactId } : {}),
        signal: context.abortSignal,
      });

      const owner = await readOwner(api, api.conversationId, context);

      await api.commit((tx) => recordClaudeArtifact(tx, owner, artifact), context);

      return {
        output: [
          {
            type: 'text' as const,
            text: publishedText(artifact, args.artifactId, source?.missing ?? []),
          },
        ],
        details: artifact,
      };
    },
  });

const CLAUDE_ARTIFACTS =
  'When the owner asks for a claude.ai artifact, or to update one on claude.ai, publish it with claude_artifact, loaded with tool_search. Use create_artifact for local Visor artifacts.';

export const createClaudeArtifactExtension = (dependencies: ClaudeArtifactDependencies) =>
  defineExtension({
    name: 'durable.claude-artifacts',
    sections: [
      section('claude-artifacts', async (input, context) => {
        const offered = [...input.agent.tools, ...input.agent.deferred].some(
          ({ name }) => name === TOOL_NAMES.claude_artifact,
        );

        if (!offered || !isClaudeArtifactProvider(input.agent.model?.provider)) return undefined;

        if ((await readOwnedItem(input.read, input.conversationId, context)).item?.sandboxed) {
          return undefined;
        }

        return (await dependencies.signedIn()) ? CLAUDE_ARTIFACTS : undefined;
      }),
    ],
    tools: [claudeArtifactTool(dependencies)],
  });
