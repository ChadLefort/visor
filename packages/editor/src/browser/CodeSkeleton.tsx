import { Bone, skeleton } from '@visor/ui/feedback/Skeleton';
import type { FC } from 'react';

import { CodeLinesSkeleton } from '../code-view/CodeLinesSkeleton';

import './assets/code.css';
import '../symbols/assets/symbols.css';

export const PreviewLinesSkeleton: FC<{ label: string }> = ({ label }) => (
  <div className="diff-preview code-file code-file-skeleton" {...skeleton(label)}>
    <CodeLinesSkeleton lines={20} />
  </div>
);

const PreviewSkeleton: FC<{ label: string }> = ({ label }) => (
  <>
    <div className="editor-file-actions" />
    <PreviewLinesSkeleton label={label} />
  </>
);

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
  editor?: boolean;
};

export const CodeFileSkeleton: FC<CodeFileSkeletonProps> = ({ label, editor }) =>
  editor ? <EditorSkeleton label={label} /> : <PreviewSkeleton label={label} />;
