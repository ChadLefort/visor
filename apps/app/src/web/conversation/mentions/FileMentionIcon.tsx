import { File } from 'lucide-react';
import { lazy, Suspense } from 'react';
import type { FC } from 'react';

const FileTypeIcon = lazy(() =>
  import('@visor/editor/tree/FileTypeIcon').then((module) => ({
    default: module.FileTypeIcon,
  })),
);

export const FileMentionIcon: FC<{ path: string }> = ({ path }) => (
  <Suspense fallback={<File size={14} aria-hidden="true" />}>
    <FileTypeIcon path={path} />
  </Suspense>
);
