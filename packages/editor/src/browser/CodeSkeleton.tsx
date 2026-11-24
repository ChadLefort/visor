import { Bone, skeleton } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { CodeLinesSkeleton } from '../code-view/CodeLinesSkeleton';

import './assets/code.css';
import '../symbols/assets/symbols.css';

/** A preview's lines on their way, where the preview's lines will be. */
export const PreviewLinesSkeleton: FC<{ label: string }> = ({ label }) => (
  <div className="diff-preview code-file code-file-skeleton" {...skeleton(label)}>
    <CodeLinesSkeleton lines={20} />
  </div>
);

/** A file in a finder or picker preview on its way: its actions row, then its lines. */
const PreviewSkeleton: FC<{ label: string }> = ({ label }) => (
  <>
    <div className="editor-file-actions" />
    <PreviewLinesSkeleton label={label} />
  </>
);

/** The editor on its way: its breadcrumb, the gutter and lines filling it, its status line. */
export const EditorSkeleton: FC<{ label?: string }> = ({ label }) => (
  <div className="file-editor code-editor-skeleton" {...(label ? skeleton(label) : {})}>
    <div className="symbol-breadcrumbs">
      <Bone width="3ch" />
      <Bone width="10ch" />
    </div>
    <div className="file-editor-body">
      <CodeLinesSkeleton />
    </div>
    <div className="code-status">
      <Bone width="14ch" />
      <Bone width="24ch" className="code-editor-skeleton-facts" />
    </div>
  </div>
);

type CodeFileSkeletonProps = {
  label: string;
  /** The Code view's editor, with its breadcrumb and status line, rather than a preview's lines. */
  editor?: boolean;
};

/** An open file on its way, in the editor or a preview, as it will show. */
export const CodeFileSkeleton: FC<CodeFileSkeletonProps> = ({ label, editor }) =>
  editor ? <EditorSkeleton label={label} /> : <PreviewSkeleton label={label} />;
