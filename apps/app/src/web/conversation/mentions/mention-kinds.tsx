import { agentLabel } from '@visor/shared/agents/agent-label';
import { mentionFolder, mentionShown } from '@visor/shared/composer/mention-rows';
import type { Mention } from '@visor/shared/composer/mentions';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { InstanceBadge } from '@visor/ui/marks/InstanceBadge';
import { MessagesSquare, Users, Workflow } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';

import { AgentGlyph, AgentStatusIcon, agentToneStyle } from '~/web/runs/agents/agent-identity';

import { FileMentionIcon } from './FileMentionIcon';

type MentionKind<M extends Mention> = {
  title: (mention: M) => string;
  /** Its icon; in the @ menu a chat sits under its instance, so it shows as a chat instead. */
  mark: (mention: M, inMenu: boolean) => ReactNode;
  /** Its name where it's more than what `mentionShown` says. */
  name?: (mention: M, inMenu: boolean) => ReactNode;
  after?: (mention: M) => ReactNode;
  identity?: (mention: M) => CSSProperties;
};

type Of<Kind extends Mention['kind']> = Extract<Mention, { kind: Kind }>;

const icon = (Icon: LucideIcon) => () => <Icon size={14} aria-hidden="true" />;

const KINDS: { [Kind in Mention['kind']]: MentionKind<Of<Kind>> } = {
  instance: {
    title: ({ instance }) => `${instance.name}, a linked instance`,
    mark: ({ instance }) => <InstanceBadge {...instance} />,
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
    name: (mention, inMenu) => (inMenu ? mention.conversation.summary : mentionShown(mention).name),
  },
  model: {
    title: ({ model, thinkingLevel }) =>
      [model.name, thinkingLevel && `${thinkingLevel} thinking`].filter(Boolean).join(', '),
    mark: ({ model }) => <ProviderIcon provider={model.provider} size={14} />,
    after: ({ thinkingLevel }) =>
      thinkingLevel && <span className="inline-mention-level">{thinkingLevel}</span>,
  },
  agent: {
    title: ({ agent }) => `${agentLabel(agent)}, ${agent.statusLabel.toLowerCase()}`,
    mark: ({ agent }) => <AgentGlyph agent={agent} />,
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
    name: (mention) => (
      <>
        <span className="inline-mention-folder">{mentionFolder(mention.path)}</span>
        {mentionShown(mention).name}
      </>
    ),
  },
  definition: {
    title: ({ definition }) => `Start ${definition.name}, a new ${definition.source} subagent`,
    mark: ({ definition }) => <AgentGlyph agent={definition} />,
    identity: ({ definition }) => agentToneStyle(definition.color),
  },
  workflow: {
    title: ({ workflow }) => `${workflow.name}, a workflow`,
    mark: icon(Workflow),
  },
  council: {
    title: ({ council }) => `${council.name}, a council`,
    mark: icon(Users),
  },
  'new-agent': {
    title: () => 'Start a new subagent',
    mark: () => <AgentGlyph agent={{}} />,
    identity: () => agentToneStyle(),
  },
};

export const mentionKind = <Kind extends Mention['kind']>(
  mention: Of<Kind>,
): MentionKind<Of<Kind>> => KINDS[mention.kind];
