import { Modal } from '@visor/ui/controls';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import '~/web/assets/styles/styles.css';
import '~/web/assets/styles/desktop-frame.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/form-modal.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { type ReactNode, useEffect, useState } from 'react';
import { Dialog, ModalOverlay } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '~/web/keys/vim-preference';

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

// A host's save: each saved text is kept in the page, and it can be told to fail.
const useHostSave = (value: string) => {
  const [saved, setSaved] = useState('Some notes');
  const [fails, setFails] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    Object.assign(window, { setMarkdownSaveFails: setFails });
  }, []);

  const run = () => {
    const list = JSON.parse(document.body.dataset.saved ?? '[]') as string[];

    document.body.dataset.saved = JSON.stringify([...list, value]);

    if (fails) {
      setError('The notes could not be saved.');

      return;
    }

    setError(undefined);
    setSaved(value);
  };

  const dirty = value !== saved;

  return {
    run,
    pending: false,
    canSave: dirty,
    status: !dirty && !error ? 'Saved' : undefined,
    error,
  };
};

// In a dialog of the app's own, like the todo dialog, which focus mode must cover and come back to.
const HostDialog = ({ children }: { children: ReactNode }) => (
  <ModalOverlay className="form-modal-overlay" isOpen>
    <Modal className="form-modal">
      <Dialog className="form-modal-dialog" aria-label="Host">
        {children}
      </Dialog>
    </Modal>
  </ModalOverlay>
);

const Fixture = () => {
  const [value, setValue] = useState('Some notes');
  const [images, setImages] = useState<ImageAttachment[]>([]);
  const [compact, setCompact] = useState(false);
  const [inDialog, setInDialog] = useState(false);
  const [focusMode, setFocusMode] = useState(true);
  const save = useHostSave(value);
  // Opens the editor again on Preview, as a page does for text that's already saved.
  const [opened, setOpened] = useState({ times: 0, preview: false });

  useEffect(() => {
    document.body.dataset.value = value;
  }, [value]);

  useEffect(() => {
    Object.assign(window, {
      setMarkdownValue: setValue,
      setMarkdownCompact: setCompact,
      setMarkdownInDialog: setInDialog,
      setMarkdownFocusMode: setFocusMode,
      openMarkdownPreviewed: () => setOpened((last) => ({ times: last.times + 1, preview: true })),
      // The same editor told to preview, as a page's choice changing under it would.
      setMarkdownDefaultPreview: (preview: boolean) =>
        setOpened((last) => ({ times: last.times, preview })),
    });
    window.addEventListener('keydown', heard);

    return () => window.removeEventListener('keydown', heard);
  }, []);

  const editor = (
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
      save={save}
      focusMode={focusMode}
    />
  );

  return (
    <QueryClientProvider client={client}>
      {inDialog ? (
        <HostDialog>{editor}</HostDialog>
      ) : (
        // In a form dialog, like the cron and task editors, whose focus rings it mustn't take.
        <div className="form-modal-dialog">{editor}</div>
      )}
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
