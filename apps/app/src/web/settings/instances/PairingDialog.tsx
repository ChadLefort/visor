import type { PairingSide } from '@visor/shared/link';
import { hostnameOf } from '@visor/shared/network-names';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { type FC, type ReactNode } from 'react';
import { Heading } from 'react-aria-components';

import { InstancesDialog } from './InstancesDialog';
import { useApprovePairing, useCancelPairing, useDenyPairing } from './pairing-hooks';

const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

type PairingDialogProps = {
  side?: PairingSide;
  /** Whether this instance asked to link, and waits, or was asked, and approves or denies. */
  asked: boolean;
  /** How many other Visors are asking this one too. */
  others?: number;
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
      ? { title: `Link ${side.name}?`, body: `${side.name} approved. Waiting for it to join…` }
      : { title: `Link with ${side.name}?`, body: `Joining ${side.name}'s group…` };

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

const others = (count: number) =>
  count > 0
    ? ` ${count === 1 ? 'One other Visor is' : `${count} other Visors are`} asking too, each with its own code.`
    : '';

type ActionsProps = {
  done: boolean;
  onClose: () => void;
  answer?: { busy: boolean; onApprove: () => void; onDeny: () => void };
};

const Actions: FC<ActionsProps> = ({ done, onClose, answer }) => (
  <div className="confirm-actions">
    {done && (
      <Button className="button button-primary" autoFocus onPress={onClose}>
        Done
      </Button>
    )}
    {!done && !answer && (
      <Button className="button button-quiet" onPress={onClose}>
        Cancel
      </Button>
    )}
    {!done && answer && (
      <>
        <Button className="button button-quiet" isDisabled={answer.busy} onPress={answer.onDeny}>
          Deny
        </Button>
        <Button
          className="button button-primary"
          isDisabled={answer.busy}
          onPress={answer.onApprove}
        >
          Approve
        </Button>
      </>
    )}
  </div>
);

type LinkingProps = { side: PairingSide; asked: boolean; others: number; onClose: () => void };

// Both sides show the code. The side that asked waits; the side asked waits for the owner to
// approve once both match, or close it to deny.
const Linking: FC<LinkingProps> = ({ side, asked, others: count, onClose }) => {
  const approve = useApprovePairing();
  const deciding = !asked && side.state === 'confirm';

  return (
    <>
      {asked ? (
        <ShownCode side={side}>Approve it on {side.name} if it shows the same code:</ShownCode>
      ) : (
        <ShownCode side={side}>
          {side.name} at {hostnameOf(side.url)} wants to link.{others(count)} Approve only if{' '}
          {side.name} shows the same code, and only link a Visor that is yours.
        </ShownCode>
      )}
      <p>{message(side, asked).body}</p>
      {side.error && <ErrorNotice>{side.error}</ErrorNotice>}
      {approve.error && <ErrorNotice>{errorText(approve.error)}</ErrorNotice>}
      <Actions
        done={side.state === 'linked' || side.state === 'failed'}
        onClose={onClose}
        answer={
          deciding
            ? {
                busy: approve.isPending,
                onApprove: () => approve.mutate(side.id),
                onDeny: onClose,
              }
            : undefined
        }
      />
    </>
  );
};

export const PairingDialog: FC<PairingDialogProps> = ({
  side,
  asked,
  others = 0,
  pending,
  onClose,
}) => {
  const cancel = useCancelPairing();
  const deny = useDenyPairing();
  const title = side ? message(side, asked).title : 'Link a Visor';

  // Closing a request this instance was asked about, still unanswered, turns it down.
  const close = () => {
    if (side && asked) cancel.mutate(side.id);
    else if (side?.state === 'confirm') deny.mutate(side.id);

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
        <Linking side={side} asked={asked} others={others} onClose={close} />
      ) : (
        <>
          {pending}
          <Actions done={false} onClose={close} />
        </>
      )}
    </InstancesDialog>
  );
};
