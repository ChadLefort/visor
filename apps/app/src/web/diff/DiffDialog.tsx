import { DiffSkeleton } from '@visor/editor/code-view/DiffSkeleton';
import { IconButton, Modal } from '@visor/ui/controls';
import { morph } from '@visor/ui/disclosure-motion';
import { FileDiff, Maximize2, Minimize2, X } from 'lucide-react';
import { type FC, lazy, Suspense, useState } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';

import { ExpandedRail } from '@/web/shell/ExpandedNavigation';
import '@visor/editor/code-view/assets/diff.css';

const DiffViewer = lazy(() =>
  import('./DiffViewer').then((module) => ({ default: module.DiffViewer })),
);

type DiffDialogProps = {
  ticketKey: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
};

export const DiffModal: FC<DiffDialogProps & { file?: string }> = ({
  ticketKey,
  file,
  isOpen,
  onOpenChange,
}) => {
  const [expanded, setExpanded] = useState(true);

  const setOpen = (open: boolean) => {
    setExpanded(true);
    onOpenChange(open);
  };

  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={setOpen}
      className={`diff-overlay dialog-overlay${expanded ? ' diff-overlay-expanded' : ''}`}
      isDismissable
    >
      <Modal className="diff-modal dialog-modal">
        <Dialog className="diff-dialog diff-window" data-diff-window>
          <ExpandedRail active={expanded} onNavigate={() => setOpen(false)} />
          <div className="expanded-view-content">
            <header className="diff-heading">
              <div>
                <Heading slot="title">Changes</Heading>
                <span className="mono">{ticketKey}</span>
              </div>
              <div className="diff-window-actions">
                <IconButton
                  label={expanded ? 'Restore diff size' : 'Expand diff'}
                  aria-pressed={expanded}
                  onPress={(event) =>
                    morph(event.target.closest('.diff-modal'), () => setExpanded(!expanded))
                  }
                >
                  {expanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
                </IconButton>
                <IconButton label="Close diff" slot="close">
                  <X size={18} />
                </IconButton>
              </div>
            </header>
            <Suspense fallback={<DiffSkeleton label="Loading diff viewer" />}>
              <DiffViewer ticketKey={ticketKey} file={file} fullScreen={expanded} />
            </Suspense>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};

export const DiffDialog: FC<DiffDialogProps> = (props) => (
  <>
    <IconButton label="View diff" onPress={() => props.onOpenChange(true)}>
      <FileDiff size={18} />
    </IconButton>
    <DiffModal {...props} />
  </>
);
