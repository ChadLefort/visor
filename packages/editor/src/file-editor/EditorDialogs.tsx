import { usePickerKeys } from '@visor/ui/vim/usePickerKeys';
import { type FC, type Key, Suspense, useEffect, useState } from 'react';
import { Autocomplete, ListBox, ListBoxItem } from 'react-aria-components';

import { FinderOverlay, FinderPrompt } from '../finder/FinderParts';
import { useEditorHost } from '../host';
import { CallPicker } from '../symbols/CallPicker';
import { ReferencePicker } from '../symbols/LocationPicker';
import { PlacePicker, ProjectSymbolPicker } from '../symbols/PlacePickers';
import { type EditorDialog } from './file-opener';
import '../finder/assets/finder.css';

type ActionPickerProps = {
  label: string;
  actions: Extract<EditorDialog, { kind: 'actions' }>['actions'];
  onClose: () => void;
};

// The finder's prompt and rows, without a preview to sit beside.
const ActionPicker: FC<ActionPickerProps> = ({ label, actions, onClose }) => {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Key>();
  const keys = usePickerKeys({ onClose });

  const shown = actions.filter(({ title }) =>
    title.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const active = shown.find(({ title }) => title === selected) ?? shown[0];

  return (
    <FinderOverlay label={label} className="finder finder-compact" onClose={onClose}>
      <Autocomplete inputValue={query} onInputChange={setQuery}>
        <FinderPrompt
          label={label}
          placeholder={`Filter ${label.toLowerCase()}`}
          count={`${shown.length}`}
          mode={keys.mode}
          onKeyDownCapture={keys.onKeyDownCapture}
        />
        <ListBox
          className="finder-list"
          aria-label="Actions"
          autoFocus="first"
          items={shown.map((action) => ({ ...action, id: action.title }))}
          selectionMode="single"
          selectionBehavior="replace"
          disallowEmptySelection
          selectedKeys={active ? [active.title] : []}
          onSelectionChange={(next) => {
            if (next !== 'all') setSelected([...next][0]);
          }}
          onAction={(key) => {
            onClose();
            actions.find(({ title }) => title === key)?.run();
          }}
          renderEmptyState={() => <p className="finder-empty">No matches.</p>}
        >
          {(action) => (
            <ListBoxItem id={action.id} textValue={action.title} className="finder-row">
              <span className="finder-name">{action.title}</span>
            </ListBoxItem>
          )}
        </ListBox>
      </Autocomplete>
    </FinderOverlay>
  );
};

/** Draws what the editor asks of the owner, since its session lives outside React. */
export const EditorDialogs: FC = () => {
  const { DiffModal, navigation } = useEditorHost();
  const [dialog, setDialog] = useState<EditorDialog>();
  const close = () => setDialog(undefined);

  useEffect(() => navigation.connectDialogs(setDialog), [navigation]);

  if (dialog?.kind === 'actions')
    return (
      <ActionPicker
        label={dialog.label ?? 'Code actions'}
        actions={dialog.actions}
        onClose={close}
      />
    );

  const closingFirst =
    <T,>(onOpen: (target: T) => void) =>
    (target: T) => {
      close();
      onOpen(target);
    };

  if (dialog?.kind === 'diff')
    return (
      <Suspense fallback={null}>
        <DiffModal isOpen ticketKey={dialog.ticketKey} file={dialog.file} onOpenChange={close} />
      </Suspense>
    );

  if (dialog?.kind === 'references')
    return <ReferencePicker {...dialog} onOpen={closingFirst(dialog.onOpen)} onClose={close} />;

  if (dialog?.kind === 'places')
    return <PlacePicker {...dialog} onOpen={closingFirst(dialog.onOpen)} onClose={close} />;

  if (dialog?.kind === 'calls')
    return <CallPicker {...dialog} onOpen={closingFirst(dialog.onOpen)} onClose={close} />;

  if (dialog?.kind === 'project-symbols')
    return <ProjectSymbolPicker {...dialog} onOpen={closingFirst(dialog.onOpen)} onClose={close} />;

  return null;
};
