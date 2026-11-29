import type { FC, ReactNode } from 'react';

import { FORMATS } from './formats';

type EditorBarBonesProps = {
  label: ReactNode;
  previewing: boolean;
  focusMode?: boolean;
  tabs?: readonly [ReactNode, ReactNode];
};

export const EditorBarBones: FC<EditorBarBonesProps> = ({
  label,
  previewing,
  focusMode = true,
  tabs = ['Write', 'Preview'],
}) => (
  <div className="markdown-editor-bar">
    <span className="markdown-editor-label" data-setting-label>
      {label}
    </span>
    <div className="markdown-editor-controls">
      <div className="markdown-editor-tabs">
        <span className="markdown-editor-tab" data-selected={!previewing || undefined}>
          {tabs[0]}
        </span>
        <span className="markdown-editor-tab" data-selected={previewing || undefined}>
          {tabs[1]}
        </span>
      </div>
      {focusMode && <span className="icon-button markdown-editor-focus" />}
    </div>
  </div>
);

export const ToolbarBones: FC<{ canAttach?: boolean }> = ({ canAttach = false }) => (
  <div className="markdown-toolbar">
    {Array.from({ length: FORMATS.length + (canAttach ? 1 : 0) }, (_, index) => (
      <span key={index} className="icon-button" />
    ))}
  </div>
);
