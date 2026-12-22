import type { MentionItem } from '@visor/shared/composer/mention-options';
import { mentionDetail, mentionSections } from '@visor/shared/composer/mention-rows';
import { errorText } from '@visor/ui/api';
import type { FC } from 'react';
import { useInteractOutside } from 'react-aria';
import { Pressable } from 'react-aria-components';

import { useRoomAbove } from '~/web/conversation/useRoomAbove';

import { InlineMention, OwnModelIdentity } from './InlineMention';
import { unavailable } from './useMentionMenu';
import type { useMentionMenu } from './useMentionMenu';

type Menu = ReturnType<typeof useMentionMenu>;

const status = (menu: Menu) => {
  if (menu.files && menu.limitReached) {
    return 'Include up to 10 files. Remove a file to include another.';
  }

  if (menu.items.length && menu.levelsOf) {
    return '↑↓ to choose a thinking level · Enter or Tab to pick · Esc to keep it';
  }

  if (menu.items.length && menu.modelsFor) {
    return '↑↓ to choose a model · Enter or Tab to pick · Esc to keep its own';
  }

  if (menu.items.length) return '↑↓ to choose · Enter or Tab to pick · Esc to cancel';

  if (menu.loading) return 'Finding files…';

  if (menu.error) return errorText(menu.error);

  return 'No instances, subagents, models or indexed files match.';
};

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

  return (
    <div ref={ref} className="slash-menu mention-menu" data-popup>
      <div id={menu.menuId} role="listbox" aria-label="Mentions" aria-busy={menu.loading}>
        {mentionSections(menu.items, menu).map(({ group, label, items }) => {
          const heading = `${menu.menuId}-${group}`;

          return (
            <div key={group} role="group" aria-labelledby={heading}>
              <div id={heading} className="mention-menu-heading">
                {label}
              </div>
              {/* A press, not a pointerdown, so a finger scrolling the menu doesn't pick a row. */}
              {items.map((item) => {
                const index = menu.items.indexOf(item);

                return (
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
                      <span className="slash-description">{mentionDetail(item)}</span>
                    </div>
                  </Pressable>
                );
              })}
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
