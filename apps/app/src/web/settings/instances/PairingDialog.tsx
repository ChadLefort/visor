import type { PairingSide } from '@visor/shared/link';
import { hostnameOf } from '@visor/shared/network-names';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { type FC, type ReactNode } from 'react';
import { Heading } from 'react-aria-components';

import { InstancesDialog } from './InstancesDialog';
import {
  useApprovePairing,
  useCancelPairing,
  useDenyPairing,
  useMatchPairing,
} from './pairing-hooks';

const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

const finished = (side: PairingSide) => side.state === 'linked' || side.state === 'failed';

type PairingDialogProps = {
  side?: PairingSide;
  /** Whether this instance asked to link, and confirms the codes match, or was asked, and approves. */
  asked: boolean;
  pending?: ReactNode;
  onClose: () => void;
};

const message = (side: PairingSide, asked: boolean) => {
  if (side.state === 'linked')
    return {
      title: `${side.name} is linked`,
      body: asked
        ? 'It shares your profile and preferences now. Notifications still come to this instance, which leads.'
        : 'This instance shares your profile and preferences with the group now.',
    };

  if (side.state === 'waiting')
    return asked
      ? { title: `Link ${side.name}?`, body: `Waiting for ${side.name} to approve and join…` }
      : {
          title: `Link with ${side.name}?`,
          body: `Waiting for ${side.name} to confirm the code, then joining its group…`,
        };

  return asked
    ? {
        title: `Link ${side.name}?`,
        body: `Linked Visors share your profile and preferences, and this instance keeps leading.`,
      }
    : {
        title: `${side.name} wants to link`,
        body: `This instance joins ${side.name}'s group and shares your profile and preferences with it. Notifications go to the instance that leads.`,
      };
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
  /** Codes match or Cancel on the Visor that asked, Approve or Deny on the one asked. */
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

// Both sides show the code, and the link finishes once the owner confirms it on both, in either
// order: Codes match on the side that asked, Approve on the side asked. Closing either ends it.
const Linking: FC<LinkingProps> = ({ side, asked, onClose }) => {
  const match = useMatchPairing();
  const approve = useApprovePairing();
  const confirming = asked ? match : approve;

  return (
    <>
      {asked ? (
        <ShownCode side={side}>
          Check that {side.name} shows this code, then press Codes match here and Approve there:
        </ShownCode>
      ) : (
        <ShownCode side={side}>
          {side.name} at {hostnameOf(side.url)} wants to link. Approve only if {side.name} shows the
          same code, and only link a Visor that is yours.
        </ShownCode>
      )}
      <p>{message(side, asked).body}</p>
      {side.error && <ErrorNotice>{side.error}</ErrorNotice>}
      {confirming.error && <ErrorNotice>{errorText(confirming.error)}</ErrorNotice>}
      <Actions
        done={finished(side)}
        onClose={onClose}
        confirm={
          side.state === 'confirm'
            ? {
                label: asked ? 'Codes match' : 'Approve',
                dismiss: asked ? 'Cancel' : 'Deny',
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
  const title = side ? message(side, asked).title : 'Link a Visor';

  // Closing ends it: the side that asked cancels, and the side asked denies a request it hasn't
  // answered. One it answered is forgotten, or every page this instance loads would show it again.
  const close = () => {
    if (side && !asked && side.state === 'confirm') deny.mutate(side.id);
    else if (side) cancel.mutate(side.id);

    onClose();
  };

  return (
    <InstancesDialog onClose={close} className="settings-pairing" aria-label={title}>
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
    </InstancesDialog>
  );
};
