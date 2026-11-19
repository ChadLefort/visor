import { errorText } from '@visor/ui/api';
import type { FC } from 'react';
import { useInteractOutside } from 'react-aria';
import { Pressable } from 'react-aria-components';

import { useRoomAbove } from '@/web/shared/layout/useRoomAbove';

import { InlineMention, OwnModelIdentity } from './InlineMention';
import { mentionKind, MENU_GROUPS, type MenuGroup } from './mention-kinds';
import { type MentionItem, unavailable, type useMentionMenu } from './useMentionMenu';

type Menu = ReturnType<typeof useMentionMenu>;

// A chat started on an instance is listed under it, and a subagent's own model above the others.
const groupOf = (item: MentionItem) =>
  item.kind === 'own-model' ? 'model' : mentionKind(item).group;

const detail = (item: MentionItem) =>
  item.kind === 'own-model' ? item.model : mentionKind(item).detail(item);

// Instances with the chats this conversation started there say so.
const groupLabel = (
  group: MenuGroup,
  label: string,
  menu: Menu,
  rows: readonly { item: MentionItem }[],
) => {
  if (group === 'model' && menu.levelsOf) return `${menu.levelsOf.name} thinking`;

  if (group === 'model' && menu.modelsFor) return `Model for ${menu.modelsFor}`;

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

// What a row names: its mention, or a subagent's own model, which isn't one.
const MenuIdentity: FC<{ item: MentionItem }> = ({ item }) =>
  item.kind === 'own-model' ? <OwnModelIdentity /> : <InlineMention mention={item} inMenu />;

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
        {MENU_GROUPS.map(({ group, label }) => {
          const rows = indexed.filter(({ item }) => groupOf(item) === group);
          const heading = `${menu.menuId}-${group}`;

          if (!rows.length) return null;

          return (
            <div key={group} role="group" aria-labelledby={heading}>
              <div id={heading} className="mention-menu-heading">
                {groupLabel(group, label, menu, rows)}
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
