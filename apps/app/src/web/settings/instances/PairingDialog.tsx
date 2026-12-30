import type { PairingSide } from '@visor/shared/link/link';
import {
  PAIRING_WORDS,
  pairingFinished,
  pairingMessage,
  pairingWords,
} from '@visor/shared/link/pairing';
import { errorText } from '@visor/ui/api';
import { ModalDialog } from '@visor/ui/dialogs/ModalDialog';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { InstanceBadge } from '@visor/ui/marks/InstanceBadge';
import type { FC, ReactNode } from 'react';
import { Button, Heading } from 'react-aria-components';

import {
  useApprovePairing,
  useCancelPairing,
  useDenyPairing,
  useMatchPairing,
} from './pairing-hooks';

const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

type PairingDialogProps = {
  side?: PairingSide;
  asked: boolean;
  pending?: ReactNode;
  onClose: () => void;
};

const ShownCode: FC<{ side: PairingSide; children: ReactNode }> = ({ side, children }) =>
  side.code && side.state === 'confirm' ? (
    <>
      <p>{children}</p>
      <p className="settings-pairing-code" aria-label={`Code ${side.code.split('').join(' ')}`}>
        {spaced(side.code)}
      </p>
    </>
  ) : null;

type ActionsProps = {
  done: boolean;
  onClose: () => void;
  confirm?: { label: string; dismiss: string; busy: boolean; onConfirm: () => void };
};

const Actions: FC<ActionsProps> = ({ done, onClose, confirm }) => (
  <div className="confirm-actions">
    {done && (
      <Button className="button button-primary" autoFocus onPress={onClose}>
        Done
      </Button>
    )}
    {!done && (
      <Button className="button button-quiet" isDisabled={confirm?.busy} onPress={onClose}>
        {confirm?.dismiss ?? 'Cancel'}
      </Button>
    )}
    {!done && confirm && (
      <Button
        className="button button-primary"
        isDisabled={confirm.busy}
        onPress={confirm.onConfirm}
      >
        {confirm.label}
      </Button>
    )}
  </div>
);

type LinkingProps = { side: PairingSide; asked: boolean; onClose: () => void };

const Linking: FC<LinkingProps> = ({ side, asked, onClose }) => {
  const match = useMatchPairing();
  const approve = useApprovePairing();
  const confirming = asked ? match : approve;
  const message = pairingMessage(side, asked);
  const words = pairingWords(side, asked);

  return (
    <>
      <ShownCode side={side}>{message.code}</ShownCode>
      <p>{message.body}</p>
      {side.error && <ErrorNotice>{side.error}</ErrorNotice>}
      {confirming.error && <ErrorNotice>{errorText(confirming.error)}</ErrorNotice>}
      <Actions
        done={pairingFinished(side)}
        onClose={onClose}
        confirm={
          side.state === 'confirm'
            ? {
                label: words.accept,
                dismiss: words.dismiss,
                busy: confirming.isPending,
                onConfirm: () => confirming.mutate(side.id),
              }
            : undefined
        }
      />
    </>
  );
};

export const PairingDialog: FC<PairingDialogProps> = ({ side, asked, pending, onClose }) => {
  const cancel = useCancelPairing();
  const deny = useDenyPairing();
  const title = side ? pairingMessage(side, asked).title : PAIRING_WORDS.title;

  const close = () => {
    if (side && !asked && side.state === 'confirm') deny.mutate(side.id);
    else if (side) cancel.mutate(side.id);

    onClose();
  };

  return (
    <ModalDialog
      overlayClassName="confirm-overlay dialog-overlay"
      modalClassName="confirm-modal dialog-modal"
      onClose={close}
      className="settings-pairing"
      aria-label={title}
    >
      {side && (
        <div className="settings-pairing-badge">
          <InstanceBadge {...side} />
        </div>
      )}
      <Heading slot="title">{title}</Heading>
      {side ? (
        <Linking side={side} asked={asked} onClose={close} />
      ) : (
        <>
          {pending}
          <Actions done={false} onClose={close} />
        </>
      )}
    </ModalDialog>
  );
};
