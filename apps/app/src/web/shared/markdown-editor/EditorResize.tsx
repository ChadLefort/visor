import { type FC, type PointerEvent, useRef } from 'react';

import { clampEditorHeight, EDITOR_MIN_HEIGHT, useEditorHeight } from './editor-height';

const STEP = 24;

/**
 * The bar along a Markdown editor's bottom edge that drags it taller or shorter. The editors in
 * one place share the height. A double click, or Home, lets it go back to its own.
 */
export const EditorResize: FC<{ place: string }> = ({ place }) => {
  const [height, setHeight] = useEditorHeight(place);
  const drag = useRef<{ y: number; height: number }>(undefined);

  // Where a drag or a key starts from: the box as it is now, dragged before or not.
  const current = (handle: HTMLElement) =>
    handle.closest('[data-markdown-editor-panel]')?.getBoundingClientRect().height ??
    height ??
    EDITOR_MIN_HEIGHT;

  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;

    drag.current = undefined;
    event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <div
      className="markdown-editor-resize"
      role="separator"
      aria-label="Resize editor"
      aria-orientation="horizontal"
      aria-valuenow={height}
      aria-valuemin={EDITOR_MIN_HEIGHT}
      tabIndex={0}
      onPointerDown={(event) => {
        drag.current = { y: event.clientY, height: current(event.currentTarget) };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (drag.current)
          setHeight(clampEditorHeight(drag.current.height + event.clientY - drag.current.y));
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => setHeight(undefined)}
      onKeyDown={(event) => {
        if (event.key === 'Home') {
          event.preventDefault();
          setHeight(undefined);

          return;
        }

        const step = { ArrowDown: STEP, ArrowUp: -STEP }[event.key];

        if (!step) return;

        event.preventDefault();
        setHeight(clampEditorHeight(current(event.currentTarget) + step));
      }}
    />
  );
};
