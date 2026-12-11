import { use } from 'react';
import type { KeyboardEvent } from 'react';
import { mergeProps, mergeRefs } from 'react-aria';
import type { GridListItemProps } from 'react-aria-components';

import { useOrderDrag } from '~/web/order/order-drag';

import { ROW_TYPE, RowOrderContext } from './row-order';

// oxlint-disable-next-line visor/comments -- GridListItem passes on no drag or key handlers
// React Aria drops a row's drag and key handlers, so they go on through its render.
export const useRowDrag = (id: string): GridListItemProps['render'] => {
  const order = use(RowOrderContext);
  const ordered = order?.ordered(id) ? order : undefined;

  const { ref, dragProps, dropProps, isDragging, landing } = useOrderDrag<HTMLDivElement>(
    ROW_TYPE,
    id,
    ordered,
  );

  if (!ordered) return undefined;

  return (props) => (
    <div
      {...mergeProps(props, dragProps, dropProps, {
        onKeyDownCapture: (event: KeyboardEvent<HTMLElement>) => ordered.keys(event, id),
      })}
      ref={mergeRefs(props.ref, ref)}
      data-dragging={isDragging || undefined}
      data-landing={landing}
    />
  );
};
