import { runtimeLabel } from '../chats/ticket';
import { OWN_MACHINE, vmAt } from '../link/vm-address';
import type { ModelOption } from '../models/model-options';
import type { MentionItem } from './mention-options';
import { conversationToken, modelToken, workflowToken } from './mentions';
import type { MentionConversation } from './mentions';

export const MENTION_GROUPS = [
  { group: 'instance', label: 'Instances' },
  { group: 'agent', label: 'Subagents' },
  { group: 'definition', label: 'Start a subagent' },
  { group: 'new-agent', label: 'General helper' },
  { group: 'workflow', label: 'Workflows' },
  { group: 'council', label: 'Councils' },
  { group: 'model', label: 'Models' },
  { group: 'file', label: 'Files' },
] as const;

type MentionGroup = (typeof MENTION_GROUPS)[number];

const groupOf = ({ kind }: MentionItem): MentionGroup['group'] => {
  if (kind === 'conversation') return 'instance';

  return kind === 'own-model' ? 'model' : kind;
};

type MentionStep = { levelsOf?: ModelOption; modelsFor?: string };

const labelOf = (
  { group, label }: MentionGroup,
  { levelsOf, modelsFor }: MentionStep,
  items: readonly MentionItem[],
) => {
  if (group === 'model' && levelsOf) return `${levelsOf.name} thinking`;

  if (group === 'model' && modelsFor) return `Model for ${modelsFor}`;

  return items.some(({ kind }) => kind === 'conversation') ? 'Instances and their chats' : label;
};

export const mentionSections = (items: readonly MentionItem[], step: MentionStep) =>
  MENTION_GROUPS.flatMap((section) => {
    const { group } = section;
    const found = items.filter((item) => groupOf(item) === group);

    return found.length ? [{ group, label: labelOf(section, step, found), items: found }] : [];
  });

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

export const mentionFolder = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

const placeDetail = (url: string) =>
  url === OWN_MACHINE ? runtimeLabel() : (vmAt(url)?.folder ?? new URL(url).host);

export const mentionDetail = (item: MentionItem): string | undefined => {
  switch (item.kind) {
    case 'instance':
      return placeDetail(item.instance.url);
    case 'conversation':
      return conversationDetail(item.conversation);
    case 'model':
      return modelToken(item.model, item.thinkingLevel).slice(1);
    case 'own-model':
      return item.model;
    case 'agent':
      return item.agent.statusLabel;
    case 'file':
      return mentionFolder(item.path);
    case 'definition':
      return item.definition.description;
    case 'workflow':
      return workflowToken(item.workflow).slice(1);
    case 'council':
      return item.council.problem ?? item.council.description;
    case 'new-agent':
      return 'Start a general helper';
  }
};
