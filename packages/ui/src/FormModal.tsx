import { X } from 'lucide-react';
import { type FC, type ReactNode, useRef, useState } from 'react';
import { Dialog, Form, FormContext, Heading, ModalOverlay } from 'react-aria-components';

import { errorText } from './api';
import { Button, IconButton, Modal } from './controls';
import { ErrorNotice } from './ErrorNotice';
import { type DraftForm, onDraftSubmit, submitDraft } from './form';
import { matchesAction } from './keys/keymap';
import './assets/form-modal.css';

type FormModalBodyProps = { form: DraftForm; children: ReactNode };

const FormModalBody: FC<FormModalBodyProps> = ({ form, children }) => (
  // oxlint-disable-next-line react-doctor/no-static-element-interactions -- A delegated save shortcut (⌘Enter by default) for the fields inside; the div takes no focus itself.
  <div
    className="form-modal-body"
    onKeyDown={(event) => {
      // A dialog opened from this one is outside it on the page, though inside it in React.
      if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;

      if (matchesAction(event, 'edit.save')) {
        event.preventDefault();

        const active = event.currentTarget.ownerDocument.activeElement;

        // React Aria number fields commit their edited value on blur, before we check the draft.
        if (active instanceof HTMLElement) active.blur();

        submitDraft(form);
      }
    }}
  >
    {children}
  </div>
);

type FormModalFooterProps = {
  pending: boolean;
  canSave: boolean;
  saveLabel: string;
  problem?: string;
  error?: unknown;
  children: ReactNode;
};

const FormModalFooter: FC<FormModalFooterProps> = ({
  pending,
  canSave,
  saveLabel,
  problem,
  error,
  children,
}) => (
  <>
    {problem && !pending && (
      <p className="form-modal-problem" role="status">
        {problem}
      </p>
    )}
    {Boolean(error) && (
      <div className="form-modal-error">
        <ErrorNotice>{errorText(error)}</ErrorNotice>
      </div>
    )}
    <footer className="form-modal-footer">
      {children}
      <Button className="button button-approve" type="submit" isDisabled={!canSave}>
        {pending ? 'Saving...' : saveLabel}
      </Button>
    </footer>
  </>
);

type FormModalProps = {
  title: string;
  form: DraftForm;
  pending: boolean;
  canSave: boolean;
  saveLabel: string;
  onClose: () => void;
  /** The save's error, shown above the actions while the draft stays open. */
  error?: unknown;
  /** Why the draft can't be saved yet. */
  problem?: string;
  /** Server field errors, keyed by each field's `name`. */
  validationErrors?: Record<string, string | string[]>;
  /**
   * The header's content in place of the title, like a todo's checkbox and editable title. The
   * title still names the dialog.
   */
  heading?: ReactNode;
  /** Before the actions, like Delete. */
  footer?: ReactNode;
  /** Header buttons before Close, like the todo dialog's Focus. */
  actions?: ReactNode;
  /** Sizes and lays out the body, as `.todo-editor .form-modal-body`. */
  className?: string;
  children: ReactNode;
};

// Closing plays the dialog's way out first, then tells the page, which takes it away.
const useAnimatedClose = (onClose: () => void) => {
  const [closing, setClosing] = useState(false);
  const overlay = useRef<HTMLDivElement>(null);

  const close = () => {
    setClosing(true);
    requestAnimationFrame(() => {
      const leaving = overlay.current?.getAnimations({ subtree: true }) ?? [];

      void Promise.all(leaving.map((animation) => animation.finished.catch(() => undefined))).then(
        onClose,
      );
    });
  };

  return { closing, overlay, close };
};

/**
 * A create or edit form over the page, full screen on phones. It can't be dismissed while saving,
 * the save shortcut works from any field, and the header and actions stay put as the body scrolls.
 * Close and Escape leave without saving.
 */
export const FormModal: FC<FormModalProps> = ({
  title,
  form,
  pending,
  canSave,
  saveLabel,
  onClose,
  error,
  problem,
  validationErrors,
  heading,
  footer,
  actions,
  className,
  children,
}) => {
  const { closing, overlay, close } = useAnimatedClose(onClose);

  return (
    <ModalOverlay
      ref={overlay}
      className="form-modal-overlay dialog-overlay"
      isOpen={!closing}
      isDismissable={!pending}
      onOpenChange={(open) => {
        if (!open && !pending) close();
      }}
    >
      <Modal
        className={className ? `form-modal dialog-modal ${className}` : 'form-modal dialog-modal'}
        isKeyboardDismissDisabled={pending}
      >
        <Dialog className="form-modal-dialog" aria-label={heading ? title : undefined}>
          {/* A form opened from another's dialog would take on that form's props, its submit too. */}
          <FormContext.Provider value={null}>
            <Form onSubmit={onDraftSubmit(form)} validationErrors={validationErrors}>
              <header className="form-modal-header">
                {heading ?? <Heading slot="title">{title}</Heading>}
                {actions}
                <IconButton label="Close" slot="close" isDisabled={pending}>
                  <X size={20} />
                </IconButton>
              </header>
              <FormModalBody form={form}>{children}</FormModalBody>
              <FormModalFooter
                pending={pending}
                canSave={canSave}
                saveLabel={saveLabel}
                problem={problem}
                error={error}
              >
                {footer}
              </FormModalFooter>
            </Form>
          </FormContext.Provider>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};
