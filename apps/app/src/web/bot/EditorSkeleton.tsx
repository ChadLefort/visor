import { Lines } from '@visor/ui/feedback/Skeleton';
import type { FC } from 'react';

import { EditorBarBones } from '~/web/shared/markdown-editor/EditorBones';

type EditorSkeletonProps = { label: string; lines: number; offset?: number };

export const EditorSkeleton: FC<EditorSkeletonProps> = ({ label, lines, offset = 0 }) => (
  <div className="markdown-editor" inert>
    <EditorBarBones label={label} previewing />
    <div className="markdown-editor-panel markdown-editor-preview skeleton-stack">
      <Lines count={lines} offset={offset} />
    </div>
  </div>
);
