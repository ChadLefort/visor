import { useQueryClient } from '@tanstack/react-query';
import { coarsePointer } from '@visor/ui/responsive/media-query';
import { use } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';
import { mergeProps, mergeRefs } from 'react-aria';
import type { GridListItemProps } from 'react-aria-components';

import { cachedConversation } from '~/web/archive/archive';
import { deselect } from '~/web/conversation-list/store';
import { useOrderDrag } from '~/web/order/order-drag';
import { PAGE_DRAG, useCanSplit } from '~/web/panes/window/pane-window';
import { useConversationPage } from '~/web/router/workspace-state';

import { ROW_TYPE, RowOrderContext } from './row-order';

// oxlint-disable-next-line visor/comments -- GridListItem passes on no drag or key handlers
// React Aria drops a row's drag and key handlers, so they go on through its render.
export const useRowDrag = (id: string): GridListItemProps['render'] => {
  const order = use(RowOrderContext);
  const ordered = order?.ordered(id) ? order : undefined;
  const client = useQueryClient();
  const pageOf = useConversationPage();
  const opens = useCanSplit() && !coarsePointer();

  const { ref, dragProps, dropProps, isDragging, landing } = useOrderDrag<HTMLDivElement>(
    ROW_TYPE,
    id,
    ordered,
  );

  if (!ordered && !opens) return undefined;

  const orderProps = ordered && {
    ...mergeProps(dragProps, dropProps),
    onKeyDownCapture: (event: KeyboardEvent<HTMLElement>) => ordered.keys(event, id),
  };

  const pageProps = opens
    ? {
        draggable: true,
        onDragStart: ({ dataTransfer }: DragEvent) => {
          // oxlint-disable-next-line visor/comments -- React Aria picks a row as its press goes down
          deselect(id);

          if (cachedConversation(client, id)) dataTransfer.setData(PAGE_DRAG, pageOf(id));
        },
      }
    : undefined;

  return (props) => (
    <div
      {...mergeProps(props, orderProps, pageProps)}
      ref={mergeRefs(props.ref, ref)}
      data-dragging={isDragging || undefined}
      data-landing={landing}
    />
  );
};
