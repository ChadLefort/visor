import type { UseQueryResult } from '@tanstack/react-query';
import { useBlocker, useLocation, useRouter } from '@tanstack/react-router';
import { shortCommit } from '@visor/shared/git/commit-ids';
import type { GithubCheck, GithubCheckState, GithubPullDetail } from '@visor/shared/github/github';
import { pullLabel } from '@visor/shared/github/pull-label';
import type { ticketPulls } from '@visor/shared/home/dashboard';
import { errorText } from '@visor/ui/api';
import { IconButton, Modal, RefreshButton } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { GithubIcon } from '@visor/ui/marks/BrandIcons';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { ExternalLink as ExternalLinkIcon, X } from 'lucide-react';
import type * as React from 'react';
import { useRef, useState } from 'react';
import {
  Dialog,
  Heading,
  ModalOverlay,
  ToggleButton,
  ToggleButtonGroup,
} from 'react-aria-components';
import { useStore } from 'zustand';

import { checkKey, pickCheck } from '~/web/github/checked-job';
import { ChecksSkeleton } from '~/web/github/ChecksSkeleton';
import { CiStatusIcon } from '~/web/github/CiStatusIcon';
import { CheckDetail, CheckList } from '~/web/github/PullChecks';

import { BackToJobs, MobileJobHeading } from './MobileJobHeading';
import { checksPreferences } from './preferences';
import '~/web/github/assets/checks.css';
import './assets/ci.css';

const useJobNavigation = () => {
  const mobile = useIsMobile();
  const [drillIndex, setDrillIndex] = useState<number>();
  const historyIndex = useLocation({ select: (location) => location.state.__TSR_index });
  const drilled = drillIndex === historyIndex;
  const list = useRef<HTMLElement>(null);
  const router = useRouter();
  const back = () => router.history.back();

  useBlocker({
    shouldBlockFn: ({ action }) => {
      if (drilled && action === 'BACK') {
        requestAnimationFrame(() => {
          list.current?.querySelector<HTMLElement>('.checks-job[data-selected]')?.focus();
        });
      }

      return false;
    },
    enableBeforeUnload: false,
  });

  const open = () => {
    if (mobile && !drilled) {
      setDrillIndex(router.history.location.state.__TSR_index + 1);
      router.history.push(router.history.location.href);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      mobile &&
      drilled &&
      event.key === 'Escape' &&
      event.target instanceof Node &&
      event.currentTarget.contains(event.target)
    ) {
      event.preventDefault();
      event.stopPropagation();
      back();
    }
  };

  return { mobile, drilled, list, open, back, onKeyDown };
};

const PullPicker: React.FC<{
  pulls: ReturnType<typeof ticketPulls>;
  states: GithubCheckState[];
  selected: string;
  onSelect: (url: string) => void;
}> = ({ pulls, states, selected, onSelect }) => (
  <ToggleButtonGroup
    className="checks-pulls"
    aria-label="Pull request"
    selectionMode="single"
    disallowEmptySelection
    selectedKeys={[selected]}
    onSelectionChange={(keys) => {
      const [url] = [...keys];

      if (typeof url === 'string') onSelect(url);
    }}
  >
    {pulls.map((pull, index) => (
      <ToggleButton key={pull.url} id={pull.url} className="checks-pull">
        <CiStatusIcon state={states[index] ?? 'running'} size={14} />
        <span className="mono">{pullLabel(pull, pulls)}</span>
      </ToggleButton>
    ))}
  </ToggleButtonGroup>
);

type ChecksModalProps = {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  pulls: ReturnType<typeof ticketPulls>;
  states: GithubCheckState[];
  shown: string;
  detail: UseQueryResult<GithubPullDetail>;
  onPick: (url: string) => void;
  onRefresh: () => void;
};

export const ChecksModal: React.FC<ChecksModalProps> = ({
  isOpen,
  onOpenChange,
  pulls,
  states,
  shown,
  detail,
  onPick,
  onRefresh,
}) => (
  <ModalOverlay
    className="checks-overlay dialog-overlay"
    isOpen={isOpen}
    onOpenChange={onOpenChange}
    isDismissable
  >
    <Modal className="checks-modal dialog-modal">
      <Dialog className="checks-dialog">
        <header className="checks-heading">
          <div>
            <Heading slot="title">Checks</Heading>
            {detail.data && (
              <span className="checks-identity">
                <span className="mono">PR #{detail.data.pull.number}</span>
                <code>{shortCommit(detail.data.merge.head)}</code>
              </span>
            )}
          </div>
          <div className="checks-heading-actions">
            <a
              className="button button-quiet"
              href={shown}
              target="_blank"
              rel="noopener noreferrer"
            >
              <GithubIcon size={16} />
              Pull request
              <ExternalLinkIcon size={14} aria-hidden="true" />
            </a>
            <RefreshButton
              label="Refresh checks"
              fetching={detail.isFetching}
              onRefresh={onRefresh}
            />
            <IconButton label="Close checks" slot="close">
              <X size={18} />
            </IconButton>
          </div>
        </header>
        {pulls.length > 1 && (
          <PullPicker pulls={pulls} states={states} selected={shown} onSelect={onPick} />
        )}
        {detail.isError && <ErrorNotice>{errorText(detail.error)}</ErrorNotice>}
        {detail.isPending && <ChecksSkeleton label="Reading checks" />}
        {detail.data && (
          <ChecksBody
            key={shown}
            repository={detail.data.pull.repository}
            checks={detail.data.checks}
          />
        )}
      </Dialog>
    </Modal>
  </ModalOverlay>
);

type ChecksBodyProps = { repository: string; checks: GithubCheck[] };

const ChecksBody: React.FC<ChecksBodyProps> = ({ repository, checks }) => {
  const [chosen, setChosen] = useState<GithubCheck>();
  const { mobile, drilled, list, open, back, onKeyDown } = useJobNavigation();
  const wrap = useStore(checksPreferences, (state) => state.wrap);
  const selected = pickCheck(checks, chosen);

  if (!selected) {
    return <p className="checks-empty">No checks reported for the latest commit.</p>;
  }

  return (
    <div
      className="checks-body"
      data-drilled={(mobile && drilled) || undefined}
      onKeyDownCapture={onKeyDown}
    >
      <nav className="checks-runs" aria-label="Checks" ref={list} data-vim-list>
        <CheckList
          checks={checks}
          selected={selected}
          onSelect={(check) => {
            setChosen(check);
            open();
          }}
        />
      </nav>
      {(!mobile || drilled) && (
        <CheckDetail
          key={checkKey(selected)}
          repository={repository}
          check={selected}
          onRerun={() => setChosen(selected)}
          {...(mobile
            ? {
                renderHeading: (props) => <MobileJobHeading {...props} onBack={back} />,
                back: <BackToJobs onBack={back} />,
                wrap,
                scrollToFailure: true,
              }
            : {})}
        />
      )}
    </div>
  );
};
