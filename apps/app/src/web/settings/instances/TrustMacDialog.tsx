import { Button, Modal } from '@visor/ui/controls';
import { KeyRound, Lock, ShieldCheck } from 'lucide-react';
import type { FC } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';

type TrustMacDialogProps = {
  isOpen: boolean;
  onNotNow: () => void;
  onContinue: () => void;
};

const POINTS = [
  {
    icon: ShieldCheck,
    title: 'Only for .local names and home network addresses',
    detail: "It can't vouch for any other website.",
  },
  {
    icon: KeyRound,
    title: 'The private key stays on this Mac',
    detail: 'Phones and browsers only get the public certificate.',
  },
  {
    icon: Lock,
    title: 'Turning sharing off removes it',
    detail: 'Phones keep theirs until you remove the profile.',
  },
];

/** Says what's about to happen before macOS asks for the owner's password or Touch ID. */
export const TrustMacDialog: FC<TrustMacDialogProps> = ({ isOpen, onNotNow, onContinue }) => (
  <ModalOverlay
    className="confirm-overlay dialog-overlay"
    isOpen={isOpen}
    isDismissable
    onOpenChange={(open) => {
      if (!open) onNotNow();
    }}
  >
    <Modal className="confirm-modal dialog-modal">
      <Dialog className="settings-trust-dialog">
        <Heading slot="title">Let this Mac trust Visor's certificates</Heading>
        <p>
          Visor makes its own certificates so phones and browsers reach this Mac over HTTPS without
          warnings. Next, macOS asks for your password or Touch ID to add them to your keychain.
        </p>
        <ul className="settings-trust-points">
          {POINTS.map(({ icon: Icon, title, detail }) => (
            <li key={title}>
              <Icon size={18} aria-hidden="true" />
              <span>
                <strong>{title}</strong>
                <span>{detail}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="confirm-actions">
          <Button className="button button-quiet" onPress={onNotNow}>
            Not now
          </Button>
          <Button className="button button-primary" autoFocus onPress={onContinue}>
            Continue
          </Button>
        </div>
      </Dialog>
    </Modal>
  </ModalOverlay>
);
