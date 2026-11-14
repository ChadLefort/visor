import { useCommands } from '@visor/ui/commands/registry';
import { Eye } from 'lucide-react';
import { useState } from 'react';

import { TOGGLE_PREVIEW } from '../tab-commands';

export type PreviewKind = 'markdown' | 'image';

const previewOf = (path: string): PreviewKind | undefined => {
  if (/\.(?:md|markdown)$/i.test(path)) return 'markdown';

  return /\.svg$/i.test(path) ? 'image' : undefined;
};

/**
 * Markdown starts as its text and an svg as its picture, each a toggle away from the other. A comment
 * box being written is in the editor, so that uncovers it for as long as it's open.
 */
export const useFilePreview = (path: string, commenting: unknown, active = true) => {
  const kind = previewOf(path);
  const [previewing, setPreviewing] = useState(kind === 'image');
  const toggle = () => setPreviewing(!previewing);

  useCommands(
    kind && active
      ? [
          {
            id: TOGGLE_PREVIEW,
            leader: 'leader.preview' as const,
            label: 'Preview this file',
            icon: Eye,
            run: toggle,
          },
        ]
      : [],
  );

  return { kind, covered: previewing && !commenting, toggle, close: () => setPreviewing(false) };
};

export type FilePreviewState = ReturnType<typeof useFilePreview>;
