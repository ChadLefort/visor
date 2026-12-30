import { ModalDialog } from '@visor/ui/dialogs/ModalDialog';
import { KeyRound, Lock, ShieldCheck } from 'lucide-react';
import type { FC } from 'react';
import { Button, Heading } from 'react-aria-components';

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

export const TrustMacDialog: FC<TrustMacDialogProps> = ({ isOpen, onNotNow, onContinue }) => (
  <ModalDialog
    overlayClassName="confirm-overlay dialog-overlay"
    modalClassName="confirm-modal dialog-modal"
    isOpen={isOpen}
    onClose={onNotNow}
    className="settings-trust-dialog"
  >
    <Heading slot="title">Let this Mac trust Visor's certificates</Heading>
    <p>
      Visor makes its own certificates so phones and browsers reach this Mac over HTTPS without
      warnings. macOS asks for your password or Touch ID next.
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
  </ModalDialog>
);
