import { join } from 'node:path';

import { MemorySettingsSchema } from '@visor/shared/agents/memory';
import { ContextBurdenSchema } from '@visor/shared/chats/context-burden';
import { ConversationSnapshotSchema, ModelCatalogSchema } from '@visor/shared/chats/conversation';
import { CodeHighlightSchema } from '@visor/shared/code/highlight';
import { HeartbeatViewSchema } from '@visor/shared/crons/heartbeat';
import {
  GithubJobLogSchema,
  GithubPullDetailSchema,
  GithubPullsSchema,
  GithubRunDetailSchema,
} from '@visor/shared/github/github';
import { DashboardSchema } from '@visor/shared/home/dashboard';
import { HomeAssistantSettingsViewSchema } from '@visor/shared/integrations/home-assistant';
import {
  JiraBoardSchema,
  JiraIssueDetailSchema,
  JiraIssueSchema,
  JiraTransitionSchema,
} from '@visor/shared/jira/jira-panel';
import { NEEDS_EVENT, NeedsSchema } from '@visor/shared/needs-you/needs-you-rows';
import { SettingsSnapshotSchema } from '@visor/shared/settings/settings';
import { SnapshotPatchSchema, StreamSnapshotSchema } from '@visor/shared/streams/snapshot-patch';
import * as z from 'zod/mini';

import { IOS } from './xcode';

export const FIXTURES = join(IOS, 'VisorKit/Tests/VisorKitTests/Fixtures');

type Capture = {
  /** Where the demo answers it. A response no route gives on its own, like a file read's colours, isn't captured. */
  path?: string;
  schema: z.ZodMiniType;
  trim?: true;
};

const issues = z.array(JiraIssueSchema);

export const CAPTURES: Record<string, Capture> = {
  'dashboard.json': { path: '/api/dashboard', schema: DashboardSchema },
  'needs.json': { path: '/api/needs', schema: NeedsSchema },
  'heartbeat.json': { path: '/api/heartbeat', schema: HeartbeatViewSchema },
  'home-assistant.json': { path: '/api/home-assistant', schema: HomeAssistantSettingsViewSchema },
  'memory.json': { path: '/api/memory', schema: MemorySettingsSchema },
  'models.json': { path: '/api/models/available', schema: ModelCatalogSchema },
  'context-burden.json': {
    path: '/api/tickets/TEST-428/context-burden',
    schema: ContextBurdenSchema,
  },
  'jira-settings.json': {
    path: '/api/settings',
    schema: z.object({
      settings: z.object({
        jiraBoard: JiraBoardSchema,
        jiraBoards: z.optional(z.array(JiraBoardSchema)),
      }),
      revision: SettingsSnapshotSchema.shape.revision,
    }),
    trim: true,
  },
  'jira-board.json': { path: '/api/jira/issues/board', schema: issues },
  'jira-subtasks.json': { path: '/api/jira/issues/board/subtasks', schema: issues },
  'jira-issue.json': { path: '/api/jira/issues/TEST-415', schema: JiraIssueDetailSchema },
  'jira-transitions.json': {
    path: '/api/jira/issues/TEST-415/transitions',
    schema: z.array(JiraTransitionSchema),
  },
  'github-pulls.json': { path: '/api/github/pulls', schema: GithubPullsSchema },
  'github-pull.json': {
    path: '/api/github/pulls/aperture/test-chambers/121',
    schema: GithubPullDetailSchema,
  },
  'github-diff.json': {
    path: '/api/github/pulls/aperture/test-chambers/121/diff',
    schema: z.object({ patch: z.string() }),
  },
  'github-run.json': {
    path: '/api/github/runs/aperture/test-chambers/9001',
    schema: GithubRunDetailSchema,
  },
  'github-job-log.json': {
    path: '/api/github/jobs/aperture/test-chambers/71/log',
    schema: GithubJobLogSchema,
  },
  'code-highlight.json': { schema: CodeHighlightSchema },
};

export const STREAMS: Record<string, Record<string, z.ZodMiniType>> = {
  'conversation.sse': {
    snapshot: z.object({
      revision: StreamSnapshotSchema.shape.revision,
      value: ConversationSnapshotSchema,
    }),
    patch: SnapshotPatchSchema,
  },
  'needs.sse': { [NEEDS_EVENT]: NeedsSchema },
};

const captured = async (origin: string, { path = '', schema, trim }: Capture) => {
  const reply = await fetch(new URL(path, origin));

  if (!reply.ok) throw new Error(`${path} answered ${reply.status}.`);

  const body: unknown = await reply.json();
  const kept = z.parse(schema, body);

  return trim ? kept : body;
};

// `bun run ios:fixtures http://127.0.0.1:<port>` rewrites them from a demo started with `--port 0`.
if (import.meta.main) {
  const origin = process.argv[2];

  if (!origin) {
    throw new Error('Usage: bun tooling/ios/ios-fixtures.ts <origin of a running dev:demo>');
  }

  for (const [name, capture] of Object.entries(CAPTURES)) {
    if (!capture.path) continue;

    await Bun.write(
      join(FIXTURES, name),
      `${JSON.stringify(await captured(origin, capture), null, 2)}\n`,
    );
  }
}
