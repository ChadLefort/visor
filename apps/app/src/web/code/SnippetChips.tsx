import { snippetLocation } from '@visor/editor/comments/review';
import { removeSnippets, usePendingSnippets } from '@visor/editor/comments/snippets';
import { IconButton } from '@visor/ui/controls';
import { MessageSquareText, TextSelect, X } from 'lucide-react';
import type { FC } from 'react';

import '@/web/shared/attachments/assets/file-attachments.css';
import '@/web/shared/attachments/assets/image-attachments.css';

/** What's been picked out of this folder's files, waiting above the composer for the next message. */
export const SnippetChips: FC<{ folder: string | undefined }> = ({ folder }) => {
  const snippets = usePendingSnippets(folder);

  if (!snippets.length) return null;

  return (
    <ul className="image-chips" aria-label="From the code">
      {snippets.map((snippet) => {
        const location = snippetLocation(snippet);

        return (
          <li key={snippet.id} className="image-chip">
            <span
              className="image-chip-open file-chip-open"
              title={[location, snippet.note ?? snippet.text].join('\n')}
            >
              {snippet.note ? (
                <MessageSquareText size={16} aria-hidden="true" />
              ) : (
                <TextSelect size={16} aria-hidden="true" />
              )}
              <span>
                {snippet.note ? `${location.split('/').pop()} · ${snippet.note}` : location}
              </span>
            </span>
            <IconButton
              className="image-chip-remove"
              label={`Remove ${location}`}
              onPress={() => removeSnippets(folder, [snippet])}
            >
              <X size={14} />
            </IconButton>
          </li>
        );
      })}
    </ul>
  );
};
