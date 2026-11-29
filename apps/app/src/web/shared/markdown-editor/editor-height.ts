import { hasFields, isRecordOf, persistedStore } from '@visor/ui/state/persisted';
import type { CSSProperties } from 'react';
import { useStore } from 'zustand';

export const EDITOR_MIN_HEIGHT = 120;

type EditorLayout = {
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

export const clampEditorHeight = (height: number) =>
  Math.round(
    Math.min(
      Math.max(height, EDITOR_MIN_HEIGHT),
      typeof innerHeight === 'number' ? innerHeight * 0.85 : height,
    ),
  );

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

export const editorHeightProps = (height: number | undefined) =>
  height === undefined
    ? {}
    : {
        'data-resized': true,
        style: { '--markdown-editor-height': `${height}px` } as CSSProperties,
      };
