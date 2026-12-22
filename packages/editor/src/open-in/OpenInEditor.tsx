import type { EditorSelection } from '@visor/shared/code/editor';
import { isInVm } from '@visor/shared/vms/in-vm';
import { IconButton, Modal } from '@visor/ui/controls/controls';
import { X } from 'lucide-react';
import type { FC } from 'react';
import { Button, Dialog, Heading, ModalOverlay } from 'react-aria-components';
import { useStore } from 'zustand';

import { useEditorHost } from '../host';
import type { OpenInPiProps } from '../host';
import { editorSettings } from '../settings/store';
import { EditorIcon } from './EditorIcon';
import { useEditorLaunch } from './useEditorLaunch';
import '../file-editor/assets/editor.css';

type OpenInEditorProps = EditorSelection & {
  compact?: boolean;
  isDisabled?: boolean;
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
  const label = selection.path ? launch.label.replace('Open in', 'Open file in') : launch.label;
  const action = { isDisabled: isDisabled || pending, onPress: () => open(selection) };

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
  const onlyHere = isInVm(props.folder);

  if ((inApp || onlyHere) && !external && props.path) return <OpenInPi {...props} />;

  return onlyHere ? null : <OpenInInstalledEditor {...props} />;
};
