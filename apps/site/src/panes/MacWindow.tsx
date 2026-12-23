import { GithubIcon } from '@visor/ui/marks/BrandIcons';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import {
  Check,
  CodeXml,
  GitPullRequest,
  Globe,
  House,
  LoaderCircle,
  MessageCircleQuestionMark,
  MessageSquare,
  MessagesSquare,
  MousePointer2,
  Plus,
  Server,
  SquareTerminal,
} from 'lucide-react';
import type { ReactNode } from 'react';

import { BenchTerminal, BoardChat, ChamberPage, UsageChat, WorktreeChat } from './PaneContents';
import type { PanesStep } from './panes-timeline';

const SIDEBAR = [
  {
    title: 'Needs you',
    rows: [
      { icon: <MessageCircleQuestionMark className="tone-warning" />, name: 'Which badge color?' },
      { icon: <GitPullRequest className="tone-accent" />, name: 'Merge #131' },
    ],
  },
  {
    title: 'Working',
    rows: [
      { icon: <LoaderCircle className="tone-accent mac-spin" />, name: 'Faster usage query' },
      { icon: <LoaderCircle className="tone-accent mac-spin" />, name: 'Update dependencies' },
    ],
  },
  {
    title: 'test-chambers',
    rows: [
      { icon: <MessageSquare className="tone-blue" />, name: 'Chamber board' },
      { icon: <MessageSquare className="tone-blue" />, name: 'Tidy old worktrees' },
      { icon: <Check className="tone-dim" />, name: 'Update the footer' },
    ],
  },
];

const Sidebar = () => (
  <div className="mac-side">
    <div className="mac-rail">
      <MascotMark size={26} />
      <House />
      <MessagesSquare className="mac-here" />
      <CodeXml />
      <Globe />
      <GithubIcon size={18} />
      <SquareTerminal />
      <Server />
    </div>
    <div className="mac-list">
      <div className="mac-lights">
        <i />
        <i />
        <i />
      </div>
      {SIDEBAR.map(({ title, rows }) => (
        <div key={title}>
          <b>{title}</b>
          {rows.map(({ icon, name }) => (
            <p key={name} className={name === 'Chamber board' ? 'mac-row mac-row-on' : 'mac-row'}>
              {icon}
              <span>{name}</span>
            </p>
          ))}
        </div>
      ))}
    </div>
  </div>
);

const Pane = ({
  at,
  icon,
  title,
  detail,
  children,
}: {
  at: string;
  icon: ReactNode;
  title: string;
  detail: string;
  children: ReactNode;
}) => (
  <div className={`mac-pane mac-pane-${at}`}>
    <p className="mac-pane-head">
      {icon}
      <b>{title}</b>
      <span>{detail}</span>
    </p>
    <div className="mac-pane-body">{children}</div>
  </div>
);

export const MacWindow = ({ step }: { step: PanesStep }) => (
  <div className="mac" data-step={step} aria-hidden="true">
    <Sidebar />
    <div className="mac-main">
      <div className="mac-tabs">
        <p>
          <span className={step === 'tab' ? '' : 'mac-tab-on'}>
            <i>1</i> Chamber board
          </span>
          {step === 'tab' && (
            <span className="mac-tab-on mac-tab-new">
              <i>2</i> Usage query
            </span>
          )}
        </p>
        <Plus />
      </div>
      <div className="mac-panes">
        <Pane at="chat" icon={<MessageSquare />} title="Chamber board" detail="test-chambers">
          <BoardChat picked={step === 'pick'} />
        </Pane>
        <Pane
          at="second"
          icon={<MessageSquare />}
          title="Tidy old worktrees"
          detail="test-chambers"
        >
          <WorktreeChat />
        </Pane>
        <Pane at="browser" icon={<Globe />} title="Chamber status" detail="localhost:4321">
          <ChamberPage picked={step === 'pick'} />
        </Pane>
        <Pane at="usage" icon={<MessageSquare />} title="Usage query" detail="visor">
          <UsageChat />
        </Pane>
        <Pane at="bench" icon={<SquareTerminal />} title="Terminal" detail="~/visor">
          <BenchTerminal />
        </Pane>
        <i className="mac-drop" />
      </div>
    </div>
    <p className="mac-ghost">
      <MessageSquare /> Tidy old worktrees
    </p>
    <MousePointer2 className="mac-cursor" />
  </div>
);
