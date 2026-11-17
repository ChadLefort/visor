import { hasFields, isRecordOf, persistedStore } from '@visor/ui/state/persisted';
import type { CSSProperties } from 'react';
import { useStore } from 'zustand';

/** The shortest a Markdown editor's box is dragged to. */
export const EDITOR_MIN_HEIGHT = 120;

type EditorLayout = {
  /** How tall the owner dragged each Markdown editor, by the place it's in. */
  heights: Record<string, number>;
};

const isHeight = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const editorLayout = persistedStore<EditorLayout>({
  key: 'visor:markdown-editor:layout',
  defaults: { heights: {} },
  accept: (value): value is EditorLayout =>
    hasFields<EditorLayout>(value, { heights: (field) => isRecordOf(field, isHeight) }),
});

/** A dragged height kept between a few lines and most of the window, as the window is now. */
export const clampEditorHeight = (height: number) =>
  Math.round(
    Math.min(
      Math.max(height, EDITOR_MIN_HEIGHT),
      typeof innerHeight === 'number' ? innerHeight * 0.85 : height,
    ),
  );

/**
 * How tall the owner dragged the Markdown editors in one place, kept on this device, with a way to
 * drag it or let it go. Places keep their own, since a comment's box and a prompt's aren't alike.
 */
export const useEditorHeight = (place: string) => {
  const stored = useStore(editorLayout, (state) => state.heights[place]);

  const set = (next: number | undefined) => {
    const rest = Object.entries(editorLayout.getState().heights).filter(([key]) => key !== place);

    editorLayout.setState({
      heights: Object.fromEntries(next === undefined ? rest : [...rest, [place, next]]),
    });
  };

  return [stored === undefined ? undefined : clampEditorHeight(stored), set] as const;
};

/** What a dragged editor's root carries, so its box, stand-in and bones are all that tall. */
export const editorHeightProps = (height: number | undefined) =>
  height === undefined
    ? {}
    : {
        'data-resized': true,
        style: { '--markdown-editor-height': `${height}px` } as CSSProperties,
      };
