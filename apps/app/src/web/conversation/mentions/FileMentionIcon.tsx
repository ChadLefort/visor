import { File } from 'lucide-react';
import { type FC, lazy, Suspense } from 'react';

// The file tree's icons come with their sprite sheet, so they load once a file is mentioned.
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
