import type { Cron } from '@visor/shared/crons/crons';
import { IconButton, Modal } from '@visor/ui/controls/controls';
import { X } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';

import { CronCard } from './CronCard';
import { CronEditor } from './CronEditor';
import './assets/crons.css';
import '@visor/ui/dialogs/assets/form-modal.css';

type CronDetailsProps = { cron: Cron; onClose: () => void };

export const CronDetails: FC<CronDetailsProps> = ({ cron, onClose }) => {
  const [editing, setEditing] = useState(false);

  if (editing) return <CronEditor cron={cron} onClose={onClose} />;

  return (
    <ModalOverlay
      className="form-modal-overlay dialog-overlay"
      isOpen
      isDismissable
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal className="cron-details-modal">
        <Dialog className="cron-details">
          <header>
            <Heading slot="title">Agent schedule</Heading>
            <IconButton label="Close schedule" slot="close">
              <X size={18} />
            </IconButton>
          </header>
          <p>
            Times use {cron.timeZone.replaceAll('_', ' ')}. Switch the schedule off to pause future
            runs. Delete cancels it; existing chats stay.
          </p>
          <ul className="crons-list">
            <CronCard cron={cron} onEdit={() => setEditing(true)} onDeleted={onClose} />
          </ul>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};
