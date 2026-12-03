import { cssVars } from '@visor/shared/appearance/css-vars';
import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

export const EDITOR_MIN_HEIGHT = 120;

const EditorLayoutSchema = z.object({
  heights: z.record(z.string(), z.number().check(z.positive())),
});

const editorLayout = persistedStore<z.infer<typeof EditorLayoutSchema>>({
  key: 'visor:markdown-editor:layout',
  defaults: { heights: {} },
  schema: z.partial(EditorLayoutSchema),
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
        style: cssVars({ '--markdown-editor-height': `${height}px` }),
      };
