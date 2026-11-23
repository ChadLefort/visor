import type { GitAction, GitPreview } from '@visor/shared/git';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Button, Modal } from '@visor/ui/controls';
import type { FC } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';

import type { GitActions, GitChoice } from './git-actions';

type ListProps = { label: string; items: readonly string[] | undefined };

const PreviewList: FC<ListProps> = ({ label, items }) =>
  items?.length ? (
    <section className="git-preview-list" aria-label={label}>
      <h3>{label}</h3>
      <ul>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  ) : null;

type PreviewBodyProps = { preview: GitPreview; onAlternative: (action: GitAction) => void };

const PreviewBody: FC<PreviewBodyProps> = ({ preview, onAlternative }) => (
  <>
    <p>{preview.summary}</p>
    {preview.refused && <p className="git-preview-note">{preview.refused}</p>}
    <PreviewList label="It carries" items={preview.details} />
    <PreviewList label="It would lose" items={preview.lost} />
    <PreviewList label="It would stop on" items={preview.conflicts} />
    {!preview.undoable && <p className="git-preview-note">This can't be undone.</p>}
    {preview.alternatives.length > 0 && (
      <div className="git-preview-alternatives">
        {preview.alternatives.map(({ label, action }) => (
          <Button key={label} className="button" onPress={() => onAlternative(action)}>
            {label}
          </Button>
        ))}
      </div>
    )}
  </>
);

type GitDialogsProps = GitActions['dialogs'];

type ChoiceDialogProps = { choice: GitChoice } & Pick<GitDialogsProps, 'close' | 'run'>;

const ChoiceDialog: FC<ChoiceDialogProps> = ({ choice, close, run }) => (
  <ModalOverlay
    className="confirm-overlay dialog-overlay"
    isOpen
    isDismissable
    onOpenChange={close}
  >
    <Modal className="confirm-modal dialog-modal">
      <Dialog>
        <Heading slot="title">{choice.title}</Heading>
        <div className="git-choices">
          {choice.options.map(({ label, action }) => (
            <Button key={label} className="button" onPress={() => void run(action)}>
              {label}
            </Button>
          ))}
        </div>
        <div className="confirm-actions">
          <Button className="button button-quiet" slot="close">
            Cancel
          </Button>
        </div>
      </Dialog>
    </Modal>
  </ModalOverlay>
);

/** The preview to confirm, the choice a drop offers, or whether to run while an agent works. */
export const GitDialogs: FC<GitDialogsProps> = ({ asking, pending, close, confirm, run }) => {
  if (asking?.kind === 'choice')
    return <ChoiceDialog choice={asking.choice} close={close} run={run} />;

  return (
    <ConfirmDialog
      isOpen={asking !== undefined}
      onOpenChange={close}
      title={asking?.kind === 'agent' ? 'Visor is working here' : 'Confirm'}
      confirmLabel={asking?.kind === 'agent' ? 'Run anyway' : 'Confirm'}
      pendingLabel="Running…"
      pending={pending}
      confirmDisabled={asking?.kind === 'preview' && Boolean(asking.preview.refused)}
      tone={asking?.kind === 'preview' && !asking.preview.lost.length ? 'primary' : 'stop'}
      onConfirm={() => void confirm()}
    >
      {asking?.kind === 'preview' && (
        <PreviewBody preview={asking.preview} onAlternative={(action) => void run(action)} />
      )}
      {asking?.kind === 'agent' && <p>{asking.message}</p>}
    </ConfirmDialog>
  );
};
