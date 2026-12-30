import { IconButton } from '@visor/ui/controls/controls';
import { ModalDialog } from '@visor/ui/dialogs/ModalDialog';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Maximize2, X } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Heading } from 'react-aria-components';

import { ExpandedRail } from '~/web/shell/ExpandedNavigation';
import '@visor/editor/code-view/assets/diff.css';

type ToolFullScreenProps = {
  label: string;
  subject: string;
  children: ReactNode;
};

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
      <ModalDialog
        overlayClassName="diff-overlay diff-overlay-expanded dialog-overlay"
        modalClassName="diff-modal dialog-modal"
        isOpen={isOpen}
        onClose={() => setOpen(false)}
        className="diff-dialog diff-window"
        aria-label={`${label} ${subject}`.trim()}
      >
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
      </ModalDialog>
    </>
  );
};
