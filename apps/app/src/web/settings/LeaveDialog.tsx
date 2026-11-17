import type { useBlocker } from '@tanstack/react-router';
import { Button } from '@visor/ui/controls';
import type { FC } from 'react';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';

type LeaveDialogProps = {
  navigation: ReturnType<typeof useBlocker>;
  saving: boolean;
  dirty: boolean;
  onLeave: () => void;
};

const LEAVE_TEXT = {
  saving: 'Wait for the save to finish before leaving.',
  dirty: 'Your unsaved changes will be discarded.',
  clean: 'Your settings have been saved.',
};

export const LeaveDialog: FC<LeaveDialogProps> = ({ navigation, saving, dirty, onLeave }) => {
  if (!('status' in navigation)) return null;

  let state: keyof typeof LEAVE_TEXT = 'clean';

  if (saving) state = 'saving';
  else if (dirty) state = 'dirty';

  const leaving = !navigation.next?.pathname.startsWith('/settings');

  return (
    <ModalOverlay
      className="settings-leave-overlay"
      isOpen={navigation.status === 'blocked'}
      isDismissable
      onOpenChange={(open) => {
        if (!open && navigation.status === 'blocked') navigation.reset();
      }}
    >
      <Modal className="settings-leave-modal">
        <Dialog>
          <Heading slot="title">{leaving ? 'Leave Settings?' : 'Leave this page?'}</Heading>
          <p>{LEAVE_TEXT[state]}</p>
          <div className="settings-actions">
            <Button className="button button-quiet" autoFocus onPress={() => navigation.reset?.()}>
              Keep editing
            </Button>
            <Button
              className="button button-primary"
              isDisabled={saving}
              onPress={() => {
                onLeave();
                navigation.proceed?.();
              }}
            >
              {dirty && 'Discard and leave'}
              {!dirty && (leaving ? 'Leave Settings' : 'Leave')}
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};
