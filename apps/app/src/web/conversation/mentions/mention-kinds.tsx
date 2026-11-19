import {
  conversationToken,
  type Mention,
  type MentionConversation,
  modelToken,
  workflowToken,
} from '@visor/shared/mentions';
import { ProviderIcon } from '@visor/ui/BrandIcons';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { type LucideIcon, MessagesSquare, Users, Workflow } from 'lucide-react';
import type { ReactNode } from 'react';

import {
  AGENT_STATUS_LABELS,
  AgentGlyph,
  agentLabel,
  AgentStatusIcon,
} from '@/web/runs/agents/agent-identity';

import { FileMentionIcon } from './FileMentionIcon';

/** The @ menu's groups, in the order it lists them. */
export const MENU_GROUPS = [
  { group: 'instance', label: 'Instances' },
  { group: 'agent', label: 'Subagents' },
  { group: 'definition', label: 'Start a subagent' },
  { group: 'new-agent', label: 'General helper' },
  { group: 'workflow', label: 'Workflows' },
  { group: 'council', label: 'Councils' },
  { group: 'model', label: 'Models' },
  { group: 'file', label: 'Files' },
] as const;

export type MenuGroup = (typeof MENU_GROUPS)[number]['group'];

type MentionKind<M extends Mention> = {
  /** What it names in full, for its hover text and accessible name. */
  title: (mention: M) => string;
  /** Its icon; in the @ menu a chat sits under its instance, so it shows as a chat instead. */
  mark: (mention: M, inMenu: boolean) => ReactNode;
  name: (mention: M, inMenu: boolean) => ReactNode;
  /** Its thinking level or status, after the name. */
  after?: (mention: M) => ReactNode;
  /** A subagent's frontmatter color. */
  color?: (mention: M) => string | undefined;
  agent?: true;
  group: MenuGroup;
  /** What the @ menu says beside it. */
  detail: (mention: M) => string | undefined;
};

type Of<Kind extends Mention['kind']> = Extract<Mention, { kind: Kind }>;

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

// How it's mentioned, its model, whether it's working, and archived, as far as its instance said.
const conversationDetail = (conversation: MentionConversation) => {
  const { model, status, archived } = conversation;

  return [
    conversationToken(conversation),
    model,
    status === 'running' ? 'Running' : status && 'Done',
    archived && 'Archived',
    !status && 'Not reachable',
  ]
    .filter(Boolean)
    .join(' · ');
};

const icon = (Icon: LucideIcon) => () => <Icon size={14} aria-hidden="true" />;

/** Every kind of mention, as a chip and as a row of the @ menu. */
const KINDS: { [Kind in Mention['kind']]: MentionKind<Of<Kind>> } = {
  instance: {
    title: ({ instance }) => `${instance.name}, a linked instance`,
    mark: ({ instance }) => <InstanceBadge {...instance} />,
    name: ({ instance }) => instance.name,
    group: 'instance',
    detail: ({ instance }) => new URL(instance.url).host,
  },
  conversation: {
    title: ({ conversation }) =>
      `${conversation.summary}, a chat on ${conversation.instance.name}${conversation.archived ? ', archived' : ''}`,
    mark: ({ conversation }, inMenu) =>
      inMenu ? (
        <MessagesSquare size={14} aria-hidden="true" />
      ) : (
        <InstanceBadge {...conversation.instance} />
      ),
    name: ({ conversation }, inMenu) =>
      inMenu ? conversation.summary : `${conversation.instance.name} · ${conversation.summary}`,
    group: 'instance',
    detail: ({ conversation }) => conversationDetail(conversation),
  },
  model: {
    title: ({ model, thinkingLevel }) =>
      [model.name, thinkingLevel && `${thinkingLevel} thinking`].filter(Boolean).join(', '),
    mark: ({ model }) => <ProviderIcon provider={model.provider} size={14} />,
    name: ({ model }) => model.name,
    after: ({ thinkingLevel }) =>
      thinkingLevel && <span className="inline-mention-level">{thinkingLevel}</span>,
    group: 'model',
    detail: ({ model, thinkingLevel }) => modelToken(model, thinkingLevel).slice(1),
  },
  agent: {
    title: ({ agent }) =>
      `${agentLabel(agent)}, ${AGENT_STATUS_LABELS[agent.status].toLowerCase()}`,
    mark: ({ agent }) => <AgentGlyph agent={agent} />,
    name: ({ agent }) => agentLabel(agent),
    after: ({ agent }) => (
      <span className="inline-mention-level">
        <AgentStatusIcon status={agent.status} />
      </span>
    ),
    color: ({ agent }) => agent.color,
    agent: true,
    group: 'agent',
    detail: ({ agent }) => AGENT_STATUS_LABELS[agent.status],
  },
  file: {
    title: ({ path }) => path,
    mark: ({ path }) => <FileMentionIcon path={path} />,
    name: ({ path }) => (
      <>
        <span className="inline-mention-folder">{folderOf(path)}</span>
        {path.slice(folderOf(path).length)}
      </>
    ),
    group: 'file',
    detail: ({ path }) => folderOf(path),
  },
  definition: {
    title: ({ definition }) => `Start ${definition.name}, a new ${definition.source} subagent`,
    mark: ({ definition }) => <AgentGlyph agent={definition} />,
    name: ({ definition }) => definition.name,
    color: ({ definition }) => definition.color,
    agent: true,
    group: 'definition',
    detail: ({ definition }) => definition.description,
  },
  workflow: {
    title: ({ workflow }) => `${workflow.name}, a workflow`,
    mark: icon(Workflow),
    name: ({ workflow }) => workflow.name,
    group: 'workflow',
    detail: ({ workflow }) => workflowToken(workflow).slice(1),
  },
  council: {
    title: ({ council }) => `${council.name}, a council`,
    mark: icon(Users),
    name: ({ council }) => `Council · ${council.name}`,
    group: 'council',
    detail: ({ council }) => council.problem ?? council.description,
  },
  'new-agent': {
    title: () => 'Start a new subagent',
    mark: () => <AgentGlyph agent={{}} />,
    name: () => 'New subagent',
    agent: true,
    group: 'new-agent',
    detail: () => 'Start a general helper',
  },
};

/** How a mention of this kind shows. */
// The table is keyed by kind, which TypeScript can't relate back to the mention's own type.
export const mentionKind = <M extends Mention>(mention: M) =>
  KINDS[mention.kind] as unknown as MentionKind<M>;
