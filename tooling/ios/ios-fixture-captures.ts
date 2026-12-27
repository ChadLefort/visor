import { join } from 'node:path';

import { MemorySettingsSchema } from '@visor/shared/agents/memory';
import { BotOverviewSchema } from '@visor/shared/bot/overview';
import { ContextBurdenSchema } from '@visor/shared/chats/context-burden';
import { ModelCatalogSchema } from '@visor/shared/chats/conversation';
import { CodeHighlightSchema } from '@visor/shared/code/highlight';
import { HeartbeatViewSchema } from '@visor/shared/crons/heartbeat';
import {
  GithubJobLogSchema,
  GithubPullDetailSchema,
  GithubPullsSchema,
  GithubRunDetailSchema,
} from '@visor/shared/github/github';
import { DashboardSchema, JiraCandidateSchema } from '@visor/shared/home/dashboard';
import { HomeAssistantSettingsViewSchema } from '@visor/shared/integrations/home-assistant';
import { JiraConnectionSchema } from '@visor/shared/jira/jira-boards';
import {
  JiraBoardSchema,
  JiraIssueDetailSchema,
  JiraIssueSchema,
  JiraTransitionSchema,
} from '@visor/shared/jira/jira-panel';
import { NeedsSchema } from '@visor/shared/needs-you/needs-you-rows';
import { SettingsSnapshotSchema } from '@visor/shared/settings/settings';
import { ModelLoginStatusSchema } from '@visor/shared/setup/setup';
import { McpServerInfoSchema } from '@visor/shared/tools/capabilities';
import * as z from 'zod/mini';

import { VISORKIT } from './xcode';

export const FIXTURES = join(VISORKIT, 'Tests/VisorKitTests/Fixtures');

type Capture = {
  path?: string;
  schema: z.ZodMiniType;
  trim?: true;
};

const issues = z.array(JiraIssueSchema);

export const CAPTURES: Record<string, Capture> = {
  'dashboard.json': { path: '/api/dashboard', schema: DashboardSchema },
  'needs.json': { path: '/api/needs', schema: NeedsSchema },
  'bot-overview.json': { path: '/api/bot', schema: BotOverviewSchema },
  'heartbeat.json': { path: '/api/heartbeat', schema: HeartbeatViewSchema },
  'home-assistant.json': { path: '/api/home-assistant', schema: HomeAssistantSettingsViewSchema },
  'memory.json': { path: '/api/memory', schema: MemorySettingsSchema },
  'models.json': { path: '/api/models/available', schema: ModelCatalogSchema },
  'model-logins.json': { path: '/api/setup/models', schema: ModelLoginStatusSchema },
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
      restartRequired: SettingsSnapshotSchema.shape.restartRequired,
    }),
    trim: true,
  },
  'jira-connection.json': { path: '/api/jira/connection', schema: JiraConnectionSchema },
  'jira-assigned.json': { path: '/api/jira/assigned', schema: z.array(JiraCandidateSchema) },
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
  'mcp-servers.json': {
    path: '/api/capabilities',
    schema: z.object({ mcpServers: z.array(McpServerInfoSchema) }),
    trim: true,
  },
};

const DEMO_HOME = /\/[^"'\s]*\/visor-demo-\w+\/home/g;

export const captured = async (origin: string, { path = '', schema, trim }: Capture) => {
  const reply = await fetch(new URL(path, origin));

  if (!reply.ok) throw new Error(`${path} answered ${reply.status}.`);

  const body: unknown = JSON.parse((await reply.text()).replace(DEMO_HOME, '/home/chell'));
  const kept = z.parse(schema, body);

  return trim ? kept : body;
};
