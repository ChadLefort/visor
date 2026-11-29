import { useRef } from 'react';
import type { FC, PointerEvent } from 'react';

import { clampEditorHeight, EDITOR_MIN_HEIGHT, useEditorHeight } from './editor-height';

const STEP = 24;

export const EditorResize: FC<{ place: string }> = ({ place }) => {
  const [height, setHeight] = useEditorHeight(place);
  const drag = useRef<{ y: number; height: number }>(undefined);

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
        if (drag.current) {
          setHeight(clampEditorHeight(drag.current.height + event.clientY - drag.current.y));
        }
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
