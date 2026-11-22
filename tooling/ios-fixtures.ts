import { join } from 'node:path';

import { CodeHighlightSchema } from '@visor/shared/code/highlight';
import { ConversationSnapshotSchema } from '@visor/shared/conversation';
import { DashboardSchema } from '@visor/shared/dashboard';
import {
  GithubJobLogSchema,
  GithubPullDetailSchema,
  GithubPullsSchema,
  GithubRunDetailSchema,
} from '@visor/shared/github';
import { HeartbeatViewSchema } from '@visor/shared/heartbeat';
import { HomeAssistantSettingsViewSchema } from '@visor/shared/integrations/home-assistant';
import {
  JiraBoardSchema,
  JiraIssueDetailSchema,
  JiraIssueSchema,
  JiraTransitionSchema,
} from '@visor/shared/jira-panel';
import { MemorySettingsSchema } from '@visor/shared/memory';
import { NEEDS_EVENT, NeedsSchema } from '@visor/shared/needs-you-rows';
import { SettingsSnapshotSchema } from '@visor/shared/settings';
import { SnapshotPatchSchema, StreamSnapshotSchema } from '@visor/shared/snapshot-patch';
import * as z from 'zod/mini';

import { IOS } from './xcode';

/** The responses VisorKit's tests decode, as `bun run dev:demo` answers them. */
export const FIXTURES = join(IOS, 'VisorKit/Tests/VisorKitTests/Fixtures');

type Capture = {
  /** Where the demo answers it. A response no route gives on its own, like a file read's colours, isn't captured. */
  path?: string;
  schema: z.ZodMiniType;
  /** Keeps only what the schema names, for an answer the tests read a small part of. */
  trim?: true;
};

const issues = z.array(JiraIssueSchema);

/** Each fixture by its file name, with the schema the server's answer keeps to. */
export const CAPTURES: Record<string, Capture> = {
  'dashboard.json': { path: '/api/dashboard', schema: DashboardSchema },
  'needs.json': { path: '/api/needs', schema: NeedsSchema },
  'heartbeat.json': { path: '/api/heartbeat', schema: HeartbeatViewSchema },
  'home-assistant.json': { path: '/api/home-assistant', schema: HomeAssistantSettingsViewSchema },
  'memory.json': { path: '/api/memory', schema: MemorySettingsSchema },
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

/** Each stream fixture by its file name, with the schema each of its events' data keeps to. */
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

/** The answer at `path` from the demo at `origin`, once it keeps to its schema. */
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

  if (!origin) throw new Error('Usage: bun tooling/ios-fixtures.ts <origin of a running dev:demo>');

  for (const [name, capture] of Object.entries(CAPTURES)) {
    if (!capture.path) continue;

    await Bun.write(
      join(FIXTURES, name),
      `${JSON.stringify(await captured(origin, capture), null, 2)}\n`,
    );
  }
}
