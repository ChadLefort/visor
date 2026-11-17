import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/form-modal.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '@/web/keys/vim-preference';

import { MarkdownEditor } from './MarkdownEditor';

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

// Grace is left out once an a follows the @, so the list shows when it has caught up with the typing.
const PEOPLE = [
  { id: 'ada', label: 'Ada', markdown: '@ada' },
  { id: 'alan', label: 'Alan', markdown: '@alan' },
  { id: 'grace', label: 'Grace', markdown: '@grace' },
];

const mentions = {
  key: ['fixture'],
  load: async (query: string) => PEOPLE.filter((person) => person.id.startsWith(query)),
};

// Keys that get past the editor, as a form around it would hear them, and whether it used them.
const heard = (event: KeyboardEvent) => {
  const list = JSON.parse(document.body.dataset.heard ?? '[]') as string[];
  const key = event.defaultPrevented ? `${event.key} (used)` : event.key;

  document.body.dataset.heard = JSON.stringify([...list, key]);
};

const Fixture = () => {
  const [value, setValue] = useState('Some notes');
  const [images, setImages] = useState<ImageAttachment[]>([]);
  const [compact, setCompact] = useState(false);
  // Opens the editor again on Preview, as a page does for text that's already saved.
  const [opened, setOpened] = useState({ times: 0, preview: false });

  useEffect(() => {
    document.body.dataset.value = value;
  }, [value]);

  useEffect(() => {
    Object.assign(window, {
      setMarkdownValue: setValue,
      setMarkdownCompact: setCompact,
      openMarkdownPreviewed: () => setOpened((last) => ({ times: last.times + 1, preview: true })),
      // The same editor told to preview, as a page's choice changing under it would.
      setMarkdownDefaultPreview: (preview: boolean) =>
        setOpened((last) => ({ times: last.times, preview })),
    });
    window.addEventListener('keydown', heard);

    return () => window.removeEventListener('keydown', heard);
  }, []);

  return (
    <QueryClientProvider client={client}>
      {/* In a form dialog, like the cron and task editors, whose focus rings it mustn't take. */}
      <div className="form-modal-dialog">
        <MarkdownEditor
          key={opened.times}
          label="Notes"
          value={value}
          onChange={setValue}
          images={images}
          onImagesChange={setImages}
          mentions={mentions}
          maxLength={1000}
          compact={compact}
          defaultPreview={opened.preview}
        />
      </div>
    </QueryClientProvider>
  );
};

Object.assign(window, { setVimMode });

const root = document.getElementById('root');

if (root)
  createRoot(root).render(
    <PreferencesProvider>
      <Fixture />
    </PreferencesProvider>,
  );
