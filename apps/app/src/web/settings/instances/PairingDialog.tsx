import type { PairingSide } from '@visor/shared/link';
import { errorText } from '@visor/ui/api';
import { Button, Modal } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import type { FC, ReactNode } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';

import { useCancelPairing, useConfirmPairing } from './pairing-hooks';

const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

const hostOf = (url: string) => new URL(url).hostname;

type PairingDialogProps = {
  /** The other side, once there's one to show. */
  side?: PairingSide;
  /** Whether this instance asked, or was asked. */
  asked: boolean;
  /** What shows before there's a code, like asking the other instance or why that failed. */
  pending?: ReactNode;
  onClose: () => void;
};

// What the owner reads at each step, from the side they're on.
const message = (side: PairingSide, asked: boolean) => {
  if (side.state === 'linked')
    return {
      title: `${side.name} is linked`,
      body: asked
        ? 'It shares your profile and preferences now. Notifications still come to this instance, which leads.'
        : 'This instance shares your profile and preferences with the group now.',
    };

  if (side.state === 'waiting')
    return { title: `Link ${side.name}?`, body: `Waiting for ${side.name} to confirm…` };

  return asked
    ? {
        title: `Link ${side.name}?`,
        body: `Confirm here and on ${side.name}. Linked Visors share your profile and preferences, and this instance keeps leading.`,
      }
    : {
        title: `Link with ${side.name}?`,
        body: `This instance joins ${side.name}'s group and shares your profile and preferences with it. Notifications go to the instance that leads.`,
      };
};

const Code: FC<{ side: PairingSide; asked: boolean }> = ({ side, asked }) =>
  side.code && side.state !== 'linked' ? (
    <>
      <p>
        {asked ? '' : `${side.name} at ${hostOf(side.url)} wants to link. `}Check this code matches
        on {side.name}:
      </p>
      <p className="settings-pairing-code" aria-label={`Code ${side.code.split('').join(' ')}`}>
        {spaced(side.code)}
      </p>
    </>
  ) : null;

/** The matching code, on the instance that asked and the one it asked, the same on both. */
export const PairingDialog: FC<PairingDialogProps> = ({ side, asked, pending, onClose }) => {
  const confirm = useConfirmPairing();
  const cancel = useCancelPairing();
  const shown = side ? message(side, asked) : undefined;
  const done = side?.state === 'linked' || side?.state === 'failed';

  // Closing forgets the request on both sides, whether it ended or not, so no tab shows it again.
  const close = () => {
    if (side) cancel.mutate(side.id);

    onClose();
  };

  return (
    <ModalOverlay
      className="confirm-overlay dialog-overlay"
      isOpen
      isDismissable
      onOpenChange={(open) => !open && close()}
    >
      <Modal className="confirm-modal dialog-modal">
        <Dialog className="settings-pairing" aria-label={shown?.title ?? 'Link a Visor'}>
          {side && (
            <div className="settings-pairing-badge">
              <InstanceBadge {...side} />
            </div>
          )}
          <Heading slot="title">{shown?.title ?? 'Link a Visor'}</Heading>
          {side ? <Code side={side} asked={asked} /> : pending}
          {shown && <p>{shown.body}</p>}
          {side?.error && <ErrorNotice>{side.error}</ErrorNotice>}
          {confirm.error && <ErrorNotice>{errorText(confirm.error)}</ErrorNotice>}
          <div className="confirm-actions">
            {done ? (
              <Button className="button button-primary" autoFocus onPress={close}>
                Done
              </Button>
            ) : (
              <>
                <Button className="button button-quiet" onPress={close}>
                  Cancel
                </Button>
                <Button
                  className="button button-primary"
                  isDisabled={!side?.code || side.state !== 'confirm' || confirm.isPending}
                  onPress={() => side && confirm.mutate(side.id)}
                >
                  Confirm
                </Button>
              </>
            )}
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};
