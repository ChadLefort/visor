import '../wallpaper/wallpaper.css';
import './phone.css';

import { MascotMark } from '@visor/ui/marks/MascotMark';
import { GitPullRequest, Menu, MessageCircleQuestionMark, Plus, Server } from 'lucide-react';
import { useRef } from 'react';
import type { ReactNode } from 'react';

import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { useInView } from '../motion/useInView';
import { Did, Reply } from '../panes/PaneContents';
import { ANSWER, PHONE_LOOP, PHONE_REST, phoneAt } from './phone-timeline';

const Handset = ({ at, title, children }: { at: string; title: string; children: ReactNode }) => (
  <div className={`handset handset-${at}`}>
    <p className="handset-status">
      <b>9:41</b>
      <i />
      <b>5G</b>
    </p>
    <p className="handset-bar">
      <Menu />
      <b>{title}</b>
      <Plus />
    </p>
    {children}
  </div>
);

const NEEDS = [
  {
    icon: <MessageCircleQuestionMark className="tone-warning" />,
    name: 'Which badge color?',
    meta: 'Chamber board',
    action: 'Reply',
  },
  {
    icon: <GitPullRequest className="tone-accent" />,
    name: 'Merge #131',
    meta: 'Approved, checks passed',
    action: 'Merge',
  },
  {
    icon: <GitPullRequest className="tone-red" />,
    name: 'Fix conflicts on #121',
    meta: '2 files conflict with main',
    action: 'Resolve',
  },
  {
    icon: <Server className="tone-blue" />,
    name: 'mac-mini is low on disk',
    meta: 'Servers',
    action: 'Open',
  },
];

const NeedsPhone = () => (
  <Handset at="left" title="Needs you">
    {NEEDS.map(({ icon, name, meta, action }) => (
      <div key={name} className="handset-need">
        {icon}
        <p>
          <b>{name}</b>
          <span>{meta}</span>
        </p>
        <em>{action}</em>
      </div>
    ))}
  </Handset>
);

const ChatPhone = ({ t }: { t: number }) => {
  const { typing, sent, working, done } = phoneAt(t);

  return (
    <Handset at="middle" title="Chamber board">
      <p className="handset-you">Give every chamber a status badge.</p>
      <div className="handset-visor">
        <MascotMark size={24} />
        <p>Which color should “In test” use? Blue is taken by links.</p>
      </div>
      {sent && <p className="handset-you handset-new">{ANSWER}</p>}
      {working && (
        <div className="handset-new">
          <Did run="Edit styles/site.css" result={done ? '+9 -2' : 'working'} />
        </div>
      )}
      {done && (
        <div className="handset-visor handset-new">
          <MascotMark size={24} />
          <p>Teal it is. All 19 chambers have a badge now.</p>
        </div>
      )}
      <Reply>
        {typing === undefined ? undefined : <TypedLine text={ANSWER} elapsed={typing} />}
      </Reply>
    </Handset>
  );
};

const DIFF = [
  { line: 12, text: '.chambers {' },
  { line: 13, text: '  display: flex;', kind: 'removed' },
  { line: 13, text: '  display: grid;', kind: 'added' },
  { line: 14, text: '  gap: 16px;', kind: 'added' },
  { line: 15, text: '}' },
  { line: 16, text: '' },
  { line: 17, text: '.badge {', kind: 'added' },
  { line: 18, text: '  color: var(--teal);', kind: 'added' },
  { line: 19, text: '  font-weight: 600;', kind: 'added' },
  { line: 20, text: '}', kind: 'added' },
];

const ChangesPhone = () => (
  <Handset at="right" title="Changes">
    <p className="handset-file">
      <b>styles/site.css</b>
      <span>+14</span>
      <em>-3</em>
    </p>
    <pre className="handset-diff">
      {DIFF.map(({ line, text, kind }) => (
        <span key={`${line}-${text}`} className={kind && `diff-${kind}`}>
          <i>{line}</i>
          {text}
        </span>
      ))}
    </pre>
    <Did run="chambers.html" result="+4 -1" />
  </Handset>
);

export const Phone = () => {
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, 0.2);
  const t = useClock(useActive(ref), PHONE_LOOP, PHONE_REST);

  return (
    <section
      ref={ref}
      id="iphone"
      className={`phone${seen ? ' in' : ''}`}
      aria-labelledby="phone-title"
    >
      <div className="panes-copy">
        <h2 id="phone-title" className="display">
          And keep them by your side
        </h2>
        <p className="lede">
          Answer an agent, read what it changed or start something new from your iPhone. Hands full?
          Talk to it.
        </p>
        <span className="feature-badge">TestFlight soon</span>
      </div>
      <div className="wallpaper phone-stage" aria-hidden="true">
        <NeedsPhone />
        <ChatPhone t={t} />
        <ChangesPhone />
      </div>
    </section>
  );
};
