import type { EditorSelection } from '@visor/shared/code/editor';
import { Button, IconButton, Modal } from '@visor/ui/controls';
import { X } from 'lucide-react';
import type { FC } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';
import { useStore } from 'zustand';

import { type OpenInPiProps, useEditorHost } from '../host';
import { editorSettings } from '../settings/store';
import { EditorIcon } from './EditorIcon';
import { useEditorLaunch } from './useEditorLaunch';
import '../file-editor/assets/editor.css';

type OpenInEditorProps = EditorSelection & {
  compact?: boolean;
  isDisabled?: boolean;
  /** Always the installed editor, for where Visor's own editor is already open. */
  external?: boolean;
};

type EditorErrorProps = {
  selection: EditorSelection;
  launch: ReturnType<typeof useEditorLaunch>;
};

export const EditorLaunchError: FC<EditorErrorProps> = ({ selection, launch }) => {
  const { native, error, pending, dismiss, open } = launch;

  return (
    <ModalOverlay
      className="editor-overlay dialog-overlay"
      isOpen={Boolean(error)}
      onOpenChange={(value) => {
        if (!value) dismiss();
      }}
      isDismissable
    >
      <Modal className="editor-modal dialog-modal">
        <Dialog className="editor-dialog">
          <div className="editor-dialog-heading">
            <Heading slot="title">{launch.label}</Heading>
            <IconButton label="Close" onPress={dismiss}>
              <X size={18} />
            </IconButton>
          </div>
          <p role="alert">{error}</p>
          <p>
            <code>
              {selection.folder}
              {selection.path ? `/${selection.path}` : ''}
            </code>
          </p>
          <div className="editor-dialog-actions">
            <a className="button button-quiet" href="/settings/editor">
              Editor settings
            </a>
            {native && selection.path && (
              <Button
                className="button button-quiet"
                isDisabled={pending}
                onPress={() => open({ folder: selection.folder })}
              >
                Open whole project instead
              </Button>
            )}
            <Button className="button button-quiet" onPress={dismiss}>
              Close
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};

const OpenInInstalledEditor: FC<OpenInEditorProps> = ({ compact, isDisabled, ...selection }) => {
  const launch = useEditorLaunch();
  const { native, open, pending, editor } = launch;
  // Beside a file, say that's what opens, rather than the project it's in.
  const label = selection.path ? launch.label.replace('Open in', 'Open file in') : launch.label;
  const action = { isDisabled: isDisabled || pending, onPress: () => open(selection) };

  // Only the desktop app can open an editor on this computer.
  if (!native) return null;

  return (
    <>
      {compact ? (
        <IconButton label={label} {...action}>
          <EditorIcon editor={editor} />
        </IconButton>
      ) : (
        <Button className="button button-quiet" {...action}>
          <EditorIcon editor={editor} />
          {pending ? 'Opening…' : label}
        </Button>
      )}
      <EditorLaunchError selection={selection} launch={launch} />
    </>
  );
};

const OpenInPi: FC<OpenInPiProps> = (props) => {
  const { OpenInPi: Open } = useEditorHost();

  return <Open {...props} />;
};

export const OpenInEditor: FC<OpenInEditorProps> = ({ external, ...props }) => {
  const inApp = useStore(editorSettings, ({ inApp }) => inApp);

  // A whole project has no one file for Visor's editor to open.
  return inApp && !external && props.path ? (
    <OpenInPi {...props} />
  ) : (
    <OpenInInstalledEditor {...props} />
  );
};
