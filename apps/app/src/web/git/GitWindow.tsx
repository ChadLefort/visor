import type { DiffScope } from '@visor/shared/types';
import { IconButton, Modal } from '@visor/ui/controls';
import { morph } from '@visor/ui/disclosure-motion';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { Maximize2, Minimize2, X } from 'lucide-react';
import { type FC, useState } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';

import { DiffViewer } from '@/web/diff/DiffViewer';
import { DEFAULT_SCOPE } from '@/web/diff/scopes';
import { ExpandedRail } from '@/web/shell/ExpandedNavigation';

import { ChangeView } from './ChangeView';
import { ChatGitPanel, type ChatGitView } from './ChatGitPanel';
import { CommitView } from './CommitView';
import { GraphView } from './GraphView';
import '@visor/editor/code-view/assets/diff.css';
import './assets/git.css';

type CenterProps = {
  ticketKey: string;
  view: ChatGitView;
  onView: (view: ChatGitView) => void;
  fullScreen: boolean;
};

const Center: FC<CenterProps> = ({ ticketKey, view, onView, fullScreen }) => {
  const target = { key: ticketKey };

  if (view.kind === 'diff')
    return (
      <DiffViewer
        key={view.file}
        ticketKey={ticketKey}
        file={view.file}
        fullScreen={fullScreen}
        scope={view.scope}
        onScope={(scope) => onView({ kind: 'diff', scope })}
      />
    );

  if (view.kind === 'commit')
    return <CommitView target={target} id={view.id} fullScreen={fullScreen} />;

  if (view.kind === 'change')
    return (
      <ChangeView
        target={target}
        path={view.path}
        side={view.side}
        onSide={(side) => onView({ ...view, side })}
      />
    );

  return (
    <GraphView target={target} onOpenCommit={(row) => onView({ kind: 'commit', id: row.id })} />
  );
};

type GitWindowProps = {
  ticketKey: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  view: ChatGitView;
  onView: (view: ChatGitView) => void;
};

/** A chat's Git, the whole window: the diff, a commit or a changed file, with the Git panel beside. */
export const GitWindow: FC<GitWindowProps> = ({
  ticketKey,
  isOpen,
  onOpenChange,
  view,
  onView,
}) => {
  const [expanded, setExpanded] = useState(true);
  // A phone has room for the diff alone, which has its own comparisons.
  const isMobile = useIsMobile();

  const [tab, setTab] = useState<'changes' | 'history'>(
    view.kind === 'commit' ? 'history' : 'changes',
  );

  const scope: DiffScope = view.kind === 'diff' ? view.scope : 'working';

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
                <Heading slot="title">Git</Heading>
                <span className="mono">{ticketKey}</span>
              </div>
              <div className="diff-window-actions">
                <IconButton
                  label={expanded ? 'Restore Git size' : 'Expand Git'}
                  aria-pressed={expanded}
                  onPress={(event) =>
                    morph(event.target.closest('.diff-modal'), () => setExpanded(!expanded))
                  }
                >
                  {expanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
                </IconButton>
                <IconButton label="Close Git" slot="close">
                  <X size={18} />
                </IconButton>
              </div>
            </header>
            <div className="git-window-body">
              <div className="git-window-center">
                <Center ticketKey={ticketKey} view={view} onView={onView} fullScreen={expanded} />
              </div>
              {!isMobile && (
                <ChatGitPanel
                  ticketKey={ticketKey}
                  scope={scope}
                  onScope={(next) => onView({ kind: 'diff', scope: next })}
                  tab={tab}
                  onTab={setTab}
                  onOpen={onView}
                  showing={view}
                />
              )}
            </div>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};

type GitModalProps = {
  ticketKey: string;
  file?: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
};

/** The Git window at a file's diff, as the editor opens it from a changed line. */
export const GitModal: FC<GitModalProps> = ({ ticketKey, file, isOpen, onOpenChange }) => {
  const [view, setView] = useState<ChatGitView>({ kind: 'diff', scope: DEFAULT_SCOPE, file });

  return (
    <GitWindow
      ticketKey={ticketKey}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      view={view}
      onView={setView}
    />
  );
};
