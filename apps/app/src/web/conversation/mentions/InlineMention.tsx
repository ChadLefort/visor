import type { Mention } from '@visor/shared/mentions';
import { ProviderIcon } from '@visor/ui/BrandIcons';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { File, MessagesSquare, Users, Workflow } from 'lucide-react';
import { type FC, lazy, Suspense } from 'react';

import {
  AGENT_STATUS_LABELS,
  AgentGlyph,
  agentLabel,
  AgentStatusIcon,
} from '@/web/runs/agents/agent-identity';

import './assets/mentions.css';

// The file tree's icons come with their sprite sheet, so they load once a file is mentioned.
const FileTypeIcon = lazy(() =>
  import('@visor/editor/tree/FileTypeIcon').then((module) => ({
    default: module.FileTypeIcon,
  })),
);

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

/** What a mention names in full, for its hover text and accessible name. */
const mentionTitle = (mention: Mention) => {
  if (mention.kind === 'instance') return `${mention.instance.name}, a linked instance`;

  if (mention.kind === 'conversation')
    return `${mention.conversation.summary}, a chat on ${mention.conversation.instance.name}${mention.conversation.archived ? ', archived' : ''}`;

  if (mention.kind === 'new-agent') return 'Start a new subagent';

  if (mention.kind === 'definition')
    return `Start ${mention.definition.name}, a new ${mention.definition.source} subagent`;

  if (mention.kind === 'file') return mention.path;

  if (mention.kind === 'agent')
    return `${agentLabel(mention.agent)}, ${AGENT_STATUS_LABELS[mention.agent.status].toLowerCase()}`;

  if (mention.kind === 'workflow') return `${mention.workflow.name}, a workflow`;

  if (mention.kind === 'council') return `${mention.council.name}, a council`;

  return [mention.model.name, mention.thinkingLevel && `${mention.thinkingLevel} thinking`]
    .filter(Boolean)
    .join(', ');
};

type InlineMentionProps = { mention: Mention; inMenu?: boolean };

const MentionMark: FC<InlineMentionProps> = ({ mention, inMenu }) => {
  if (mention.kind === 'conversation')
    return inMenu ? (
      <MessagesSquare size={14} aria-hidden="true" />
    ) : (
      <InstanceBadge {...mention.conversation.instance} />
    );

  if (mention.kind === 'instance') return <InstanceBadge {...mention.instance} />;

  if (mention.kind === 'model') return <ProviderIcon provider={mention.model.provider} size={14} />;

  if (mention.kind === 'agent') return <AgentGlyph agent={mention.agent} />;

  if (mention.kind === 'definition') return <AgentGlyph agent={mention.definition} />;

  if (mention.kind === 'new-agent') return <AgentGlyph agent={{}} />;

  if (mention.kind === 'workflow') return <Workflow size={14} aria-hidden="true" />;

  if (mention.kind === 'council') return <Users size={14} aria-hidden="true" />;

  return (
    <Suspense fallback={<File size={14} aria-hidden="true" />}>
      <FileTypeIcon path={mention.path} />
    </Suspense>
  );
};

// Subagents, running or about to start, in their frontmatter color.
const agentColor = (mention: Mention) => {
  if (mention.kind === 'agent') return mention.agent.color;

  if (mention.kind === 'definition') return mention.definition.color;
};

const isAgent = (mention: Mention) =>
  mention.kind === 'agent' || mention.kind === 'definition' || mention.kind === 'new-agent';

/** A mention chip in text, or its plain identity in the autocomplete menu. */
export const InlineMention: FC<InlineMentionProps> = ({ mention, inMenu }) => (
  <span
    className={isAgent(mention) ? 'inline-mention agent-identity' : 'inline-mention'}
    data-mention={mention.kind}
    data-color={agentColor(mention)}
    title={mentionTitle(mention)}
  >
    <MentionMark mention={mention} inMenu={inMenu} />
    <span className="inline-mention-name">
      {mention.kind === 'instance' && mention.instance.name}
      {mention.kind === 'conversation' &&
        (inMenu
          ? mention.conversation.summary
          : `${mention.conversation.instance.name} · ${mention.conversation.summary}`)}
      {mention.kind === 'model' && mention.model.name}
      {mention.kind === 'agent' && agentLabel(mention.agent)}
      {mention.kind === 'definition' && mention.definition.name}
      {mention.kind === 'new-agent' && 'New subagent'}
      {mention.kind === 'workflow' && mention.workflow.name}
      {mention.kind === 'council' && `Council · ${mention.council.name}`}
      {mention.kind === 'file' && (
        <>
          <span className="inline-mention-folder">{folderOf(mention.path)}</span>
          {mention.path.slice(folderOf(mention.path).length)}
        </>
      )}
    </span>
    {mention.kind === 'model' && mention.thinkingLevel && (
      <span className="inline-mention-level">{mention.thinkingLevel}</span>
    )}
    {mention.kind === 'agent' && (
      <span className="inline-mention-level">
        <AgentStatusIcon status={mention.agent.status} />
      </span>
    )}
  </span>
);
