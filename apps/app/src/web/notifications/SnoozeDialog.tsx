import { SNOOZE_PRESETS, snoozeTime } from '@visor/shared/notifications/snooze';
import { errorText } from '@visor/ui/api';
import { BottomSheet } from '@visor/ui/bottom-sheet/BottomSheet';
import { Button, Modal } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { preloadable } from '@visor/ui/preloadable';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { Suspense, useState } from 'react';
import type { FC } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';
import '@visor/ui/dialogs/assets/confirm-dialog.css';

import { useSnoozeConversations } from './snooze';
import { snoozeTimeLabel } from './snooze-options';
import './assets/snooze.css';

// The date and time fields bring the form library and the calendar, so they load as the button to
// show them is pointed at.
const SnoozeCustomForm = preloadable(() =>
  import('./SnoozeCustomForm').then((module) => module.SnoozeCustomForm),
);

const preloadCustomForm = () => void SnoozeCustomForm.preload();

type SnoozeChoicesProps = { conversationKeys: readonly string[]; onClose: () => void };

const SnoozeChoices: FC<SnoozeChoicesProps> = ({ conversationKeys, onClose }) => {
  const snooze = useSnoozeConversations();
  const [now] = useState(() => new Date());
  const [custom, setCustom] = useState(false);

  const submit = (date: Date) =>
    snooze.mutate(
      conversationKeys.map((key) => ({ key, until: date.toISOString() })),
      { onSuccess: onClose },
    );

  return (
    <>
      <div className="snooze-choices">
        {SNOOZE_PRESETS.map((option) => {
          const date = snoozeTime(option.id, now);

          return (
            <Button
              key={option.id}
              className="button button-quiet snooze-choice"
              isDisabled={snooze.isPending}
              onPress={() => submit(date)}
            >
              <span>{option.label}</span>
              <span className="snooze-return-time">{snoozeTimeLabel(date)}</span>
            </Button>
          );
        })}
        <Button
          className="button button-quiet snooze-choice"
          isDisabled={snooze.isPending}
          onHoverStart={preloadCustomForm}
          onFocus={preloadCustomForm}
          onPressStart={preloadCustomForm}
          onPress={() => setCustom(true)}
        >
          Choose date and time
        </Button>
      </div>
      {custom && (
        <Suspense fallback={null}>
          <SnoozeCustomForm
            initialDate={snoozeTime('hour', now)}
            isPending={snooze.isPending}
            onSubmit={submit}
          />
        </Suspense>
      )}
      {snooze.error && <ErrorNotice>{errorText(snooze.error)}</ErrorNotice>}
      <div className="confirm-actions">
        <Button className="button button-quiet" onPress={onClose} isDisabled={snooze.isPending}>
          Cancel
        </Button>
      </div>
    </>
  );
};

type SnoozeDialogProps = {
  conversationKeys: readonly string[];
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
};

export const SnoozeDialog: FC<SnoozeDialogProps> = ({ conversationKeys, isOpen, onOpenChange }) => {
  const mobile = useIsMobile();

  if (mobile) {
    return (
      <BottomSheet title="Snooze" isOpen={isOpen} onOpenChange={onOpenChange}>
        <SnoozeChoices conversationKeys={conversationKeys} onClose={() => onOpenChange(false)} />
      </BottomSheet>
    );
  }

  return (
    <ModalOverlay
      className="confirm-overlay dialog-overlay"
      isOpen={isOpen}
      isDismissable
      onOpenChange={onOpenChange}
    >
      <Modal className="confirm-modal dialog-modal snooze-modal">
        <Dialog>
          <Heading slot="title">Snooze</Heading>
          <SnoozeChoices conversationKeys={conversationKeys} onClose={() => onOpenChange(false)} />
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};
