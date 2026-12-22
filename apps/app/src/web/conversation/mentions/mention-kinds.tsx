import { mentionFolder } from '@visor/shared/composer/mention-rows';
import type { Mention } from '@visor/shared/composer/mentions';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { InstanceBadge } from '@visor/ui/marks/InstanceBadge';
import { MessagesSquare, Users, Workflow } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';

import {
  AgentGlyph,
  agentLabel,
  AgentStatusIcon,
  agentToneStyle,
} from '~/web/runs/agents/agent-identity';

import { FileMentionIcon } from './FileMentionIcon';

type MentionKind<M extends Mention> = {
  title: (mention: M) => string;
  /** Its icon; in the @ menu a chat sits under its instance, so it shows as a chat instead. */
  mark: (mention: M, inMenu: boolean) => ReactNode;
  name: (mention: M, inMenu: boolean) => ReactNode;
  after?: (mention: M) => ReactNode;
  identity?: (mention: M) => CSSProperties;
};

type Of<Kind extends Mention['kind']> = Extract<Mention, { kind: Kind }>;

const icon = (Icon: LucideIcon) => () => <Icon size={14} aria-hidden="true" />;

const KINDS: { [Kind in Mention['kind']]: MentionKind<Of<Kind>> } = {
  instance: {
    title: ({ instance }) => `${instance.name}, a linked instance`,
    mark: ({ instance }) => <InstanceBadge {...instance} />,
    name: ({ instance }) => instance.name,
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
  },
  model: {
    title: ({ model, thinkingLevel }) =>
      [model.name, thinkingLevel && `${thinkingLevel} thinking`].filter(Boolean).join(', '),
    mark: ({ model }) => <ProviderIcon provider={model.provider} size={14} />,
    name: ({ model }) => model.name,
    after: ({ thinkingLevel }) =>
      thinkingLevel && <span className="inline-mention-level">{thinkingLevel}</span>,
  },
  agent: {
    title: ({ agent }) => `${agentLabel(agent)}, ${agent.statusLabel.toLowerCase()}`,
    mark: ({ agent }) => <AgentGlyph agent={agent} />,
    name: ({ agent }) => agentLabel(agent),
    after: ({ agent }) => (
      <span className="inline-mention-level">
        <AgentStatusIcon status={agent.status} />
      </span>
    ),
    identity: ({ agent }) => agentToneStyle(agent.color),
  },
  file: {
    title: ({ path }) => path,
    mark: ({ path }) => <FileMentionIcon path={path} />,
    name: ({ path }) => (
      <>
        <span className="inline-mention-folder">{mentionFolder(path)}</span>
        {path.slice(mentionFolder(path).length)}
      </>
    ),
  },
  definition: {
    title: ({ definition }) => `Start ${definition.name}, a new ${definition.source} subagent`,
    mark: ({ definition }) => <AgentGlyph agent={definition} />,
    name: ({ definition }) => definition.name,
    identity: ({ definition }) => agentToneStyle(definition.color),
  },
  workflow: {
    title: ({ workflow }) => `${workflow.name}, a workflow`,
    mark: icon(Workflow),
    name: ({ workflow }) => workflow.name,
  },
  council: {
    title: ({ council }) => `${council.name}, a council`,
    mark: icon(Users),
    name: ({ council }) => `Council · ${council.name}`,
  },
  'new-agent': {
    title: () => 'Start a new subagent',
    mark: () => <AgentGlyph agent={{}} />,
    name: () => 'New subagent',
    identity: () => agentToneStyle(),
  },
};

export const mentionKind = <Kind extends Mention['kind']>(
  mention: Of<Kind>,
): MentionKind<Of<Kind>> => KINDS[mention.kind];
