import { IconButton, Modal } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Maximize2, X } from 'lucide-react';
import { type FC, type ReactNode, useState } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';

import { ExpandedRail } from '~/web/shell/ExpandedNavigation';
import '@visor/editor/code-view/assets/diff.css';

type ToolFullScreenProps = {
  label: string;
  subject: string;
  /** The same output the row shows, so a running command keeps updating here too. */
  children: ReactNode;
};

/** Opens a tool call's output in the same window an expanded diff uses. */
export const ToolFullScreen: FC<ToolFullScreenProps> = ({ label, subject, children }) => {
  const [isOpen, setOpen] = useState(false);

  return (
    <>
      <IconButton
        label="Full screen"
        className="activity-expand"
        placement="left"
        onPress={() => setOpen(true)}
      >
        <Maximize2 size={15} />
      </IconButton>
      <ModalOverlay
        className="diff-overlay diff-overlay-expanded dialog-overlay"
        isOpen={isOpen}
        onOpenChange={setOpen}
        isDismissable
      >
        <Modal className="diff-modal dialog-modal">
          <Dialog className="diff-dialog diff-window" aria-label={`${label} ${subject}`.trim()}>
            <ExpandedRail onNavigate={() => setOpen(false)} />
            <div className="expanded-view-content">
              <header className="diff-heading activity-full-heading">
                <div>
                  <Heading slot="title">{label}</Heading>
                  {subject && <span className="mono">{subject}</span>}
                </div>
                <div className="diff-window-actions">
                  <IconButton label="Close" slot="close">
                    <X size={18} />
                  </IconButton>
                </div>
              </header>
              <div className="activity-output activity-output-full" {...{ [VIM.scroll]: true }}>
                {children}
              </div>
            </div>
          </Dialog>
        </Modal>
      </ModalOverlay>
    </>
  );
};
