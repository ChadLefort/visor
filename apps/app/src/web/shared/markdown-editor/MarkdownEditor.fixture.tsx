import { Modal } from '@visor/ui/controls/controls';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/ui/dialogs/assets/form-modal.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Dialog, ModalOverlay } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '~/web/keys/vim-mode.fixture';

import { MarkdownEditor } from './MarkdownEditor';

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

const PEOPLE = [
  { id: 'ada', label: 'Ada', markdown: '@ada' },
  { id: 'alan', label: 'Alan', markdown: '@alan' },
  { id: 'grace', label: 'Grace', markdown: '@grace' },
];

let held: Promise<void> | undefined;

const holdMentions = () => {
  held = new Promise(() => {});
};

const mentions = {
  key: ['fixture'],
  load: async (query: string) => {
    await held;

    return PEOPLE.filter((person) => person.id.startsWith(query));
  },
};

const heard = (event: KeyboardEvent) => {
  const list = JSON.parse(document.body.dataset.heard ?? '[]') as string[];
  const key = event.defaultPrevented ? `${event.key} (used)` : event.key;

  document.body.dataset.heard = JSON.stringify([...list, key]);
};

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
        <div className="form-modal-dialog">{editor}</div>
      )}
    </QueryClientProvider>
  );
};

Object.assign(window, { setVimMode, holdMentions });

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <Fixture />
    </PreferencesProvider>,
  );
}
