import { conversationToken, type Mention, type MentionConversation } from '@visor/shared/mentions';
import { errorText } from '@visor/ui/api';
import { Cpu } from 'lucide-react';
import type { FC } from 'react';
import { useInteractOutside } from 'react-aria';
import { Pressable } from 'react-aria-components';

import { AGENT_STATUS_LABELS } from '@/web/runs/agents/agent-identity';
import { useRoomAbove } from '@/web/shared/layout/useRoomAbove';

import { InlineMention } from './InlineMention';
import type { MentionItem, useMentionMenu } from './useMentionMenu';

type Menu = ReturnType<typeof useMentionMenu>;

const mentionOf = (item: MentionItem): Mention | undefined => {
  if (item.kind === 'own-model') return undefined;

  if (item.kind === 'definition') return { kind: 'definition', definition: item.definition };

  if (item.kind === 'new-agent') return { kind: 'new-agent' };

  if (item.kind === 'instance') return { kind: 'instance', instance: item.instance };

  if (item.kind === 'conversation')
    return { kind: 'conversation', conversation: item.conversation };

  if (item.kind === 'file') return { kind: 'file', path: item.path };

  if (item.kind === 'agent') return { kind: 'agent', agent: item.agent };

  if (item.kind === 'workflow') return { kind: 'workflow', workflow: item.workflow };

  if (item.kind === 'council') return { kind: 'council', council: item.council };

  return item.thinkingLevel
    ? { kind: 'model', model: item.model, thinkingLevel: item.thinkingLevel }
    : { kind: 'model', model: item.model };
};

const detail = (item: MentionItem) => {
  if (item.kind === 'definition') return item.definition.description;

  if (item.kind === 'new-agent') return 'Start a general helper';

  if (item.kind === 'instance') return new URL(item.instance.url).host;

  if (item.kind === 'conversation') return conversationDetail(item.conversation);

  if (item.kind === 'file') return item.path.slice(0, item.path.lastIndexOf('/') + 1);

  if (item.kind === 'agent') return AGENT_STATUS_LABELS[item.agent.status];

  if (item.kind === 'council') return item.council.problem ?? item.council.description;

  if (item.kind === 'own-model') return item.model;

  return item.insert.trim().slice(1);
};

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

// A chat started on an instance is listed under it, and a subagent's own model above the others.
const groupOf = (item: MentionItem) => {
  if (item.kind === 'conversation') return 'instance';

  return item.kind === 'own-model' ? 'model' : item.kind;
};

const GROUPS = [
  { kind: 'instance', label: 'Instances' },
  { kind: 'agent', label: 'Subagents' },
  { kind: 'definition', label: 'Start a subagent' },
  { kind: 'new-agent', label: 'General helper' },
  { kind: 'workflow', label: 'Workflows' },
  { kind: 'council', label: 'Councils' },
  { kind: 'model', label: 'Models' },
  { kind: 'file', label: 'Files' },
] as const;

// Instances with the chats this conversation started there say so.
const groupLabel = (
  kind: (typeof GROUPS)[number]['kind'],
  label: string,
  menu: Menu,
  rows: readonly { item: MentionItem }[],
) => {
  if (kind === 'model' && menu.levelsOf) return `${menu.levelsOf.name} thinking`;

  if (kind === 'model' && menu.modelsFor) return `Model for ${menu.modelsFor}`;

  return rows.some(({ item }) => item.kind === 'conversation')
    ? 'Instances and their chats'
    : label;
};

const status = (menu: Menu) => {
  if (menu.files && menu.limitReached)
    return 'Include up to 10 files. Remove a file to include another.';

  if (menu.items.length && menu.levelsOf)
    return '↑↓ to choose a thinking level · Enter or Tab to pick · Esc to keep it';

  if (menu.items.length && menu.modelsFor)
    return '↑↓ to choose a model · Enter or Tab to pick · Esc to keep its own';

  if (menu.items.length) return '↑↓ to choose · Enter or Tab to pick · Esc to cancel';

  if (menu.loading) return 'Finding files…';

  if (menu.error) return errorText(menu.error);

  return 'No instances, subagents, models or indexed files match.';
};

// A file past the limit, or a council whose file has a mistake, shows but can't be picked.
const unavailable = (item: MentionItem, limitReached: boolean) =>
  (item.kind === 'file' && limitReached) ||
  (item.kind === 'council' && Boolean(item.council.problem));

// What a row names: its mention, or a subagent's own model, which isn't one.
const MenuIdentity: FC<{ item: MentionItem }> = ({ item }) => {
  const mention = mentionOf(item);

  return mention ? (
    <InlineMention mention={mention} inMenu />
  ) : (
    <span className="inline-mention" data-mention="own-model">
      <Cpu size={14} aria-hidden="true" />
      <span className="inline-mention-name">Its own model</span>
    </span>
  );
};

type MentionMenuProps = { menu: Menu };

export const MentionMenu: FC<MentionMenuProps> = ({ menu }) => {
  const ref = useRoomAbove<HTMLDivElement>(menu.open);

  // A press outside closes it, as Esc does; one in the composer moves the caret, which decides.
  useInteractOutside({
    ref,
    isDisabled: !menu.open,
    onInteractOutside: (event) => {
      const composer = ref.current?.closest('.composer');

      if (!(event.target instanceof Node && composer?.contains(event.target))) menu.dismiss();
    },
  });

  if (!menu.open) return null;

  const indexed = menu.items.map((item, index) => ({ item, index }));

  return (
    <div ref={ref} className="slash-menu mention-menu" data-popup>
      <div id={menu.menuId} role="listbox" aria-label="Mentions" aria-busy={menu.loading}>
        {GROUPS.map(({ kind, label }) => {
          const rows = indexed.filter(({ item }) => groupOf(item) === kind);
          const heading = `${menu.menuId}-${kind}`;

          if (!rows.length) return null;

          return (
            <div key={kind} role="group" aria-labelledby={heading}>
              <div id={heading} className="mention-menu-heading">
                {groupLabel(kind, label, menu, rows)}
              </div>
              {/* A press, not a pointerdown, so a finger scrolling the menu doesn't pick a row. */}
              {rows.map(({ item, index }) => (
                <Pressable key={index} preventFocusOnPress onPress={() => menu.choose(index)}>
                  <div
                    id={`${menu.menuId}-${index}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={item === menu.active}
                    aria-disabled={unavailable(item, menu.limitReached) || undefined}
                    className="slash-option"
                    ref={
                      item === menu.active
                        ? (row) => row?.scrollIntoView({ block: 'nearest' })
                        : undefined
                    }
                  >
                    <MenuIdentity item={item} />
                    {item.kind === 'definition' && (
                      <span className="mention-menu-scope">
                        {item.definition.source === 'global' ? 'Global' : 'Project'} ·{' '}
                      </span>
                    )}
                    <span className="slash-description">{detail(item)}</span>
                  </div>
                </Pressable>
              ))}
            </div>
          );
        })}
      </div>
      <div className="mention-menu-status" role="status">
        {status(menu)}
      </div>
    </div>
  );
};
