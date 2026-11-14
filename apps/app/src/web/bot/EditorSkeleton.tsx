import { Lines } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { FORMATS } from '@/web/shared/markdown-editor/formats';

type EditorSkeletonProps = { label: string; lines: number; offset?: number };

/**
 * A Markdown editor while its file loads, from the editor's own classes: its fixed name, Write and
 * Preview, a blank square for each formatting button and bones for the saved text, so the editor
 * lands in the same box.
 */
export const EditorSkeleton: FC<EditorSkeletonProps> = ({ label, lines, offset = 0 }) => (
  <div className="markdown-editor" inert>
    <div className="markdown-editor-bar">
      <span className="markdown-editor-label" data-setting-label>
        {label}
      </span>
      <div className="markdown-editor-tabs">
        <span className="markdown-editor-tab" data-selected>
          Write
        </span>
        <span className="markdown-editor-tab">Preview</span>
      </div>
    </div>
    <div className="markdown-editor-panel">
      <div className="markdown-toolbar">
        {FORMATS.map(({ label: format }) => (
          <span key={format} className="icon-button" />
        ))}
      </div>
      <div className="markdown-editor-field">
        <div className="cm-editor">
          <div className="cm-scroller">
            <div className="cm-content skeleton-stack">
              <Lines count={lines} offset={offset} />
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
);
