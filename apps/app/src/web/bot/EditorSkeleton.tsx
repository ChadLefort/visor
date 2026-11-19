import { Lines } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { EditorBarBones } from '@/web/shared/markdown-editor/EditorBones';

type EditorSkeletonProps = { label: string; lines: number; offset?: number };

/**
 * A Markdown editor while its file loads, from the editor's own classes: its fixed name, Write and
 * Preview, and bones for the saved text on Preview, where saved text opens, so the editor lands in
 * the same box.
 */
export const EditorSkeleton: FC<EditorSkeletonProps> = ({ label, lines, offset = 0 }) => (
  <div className="markdown-editor" inert>
    <EditorBarBones label={label} previewing />
    <div className="markdown-editor-panel markdown-editor-preview skeleton-stack">
      <Lines count={lines} offset={offset} />
    </div>
  </div>
);
