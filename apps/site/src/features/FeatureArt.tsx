import { MascotMark } from '@visor/ui/marks/MascotMark';
import { Check, Users } from 'lucide-react';

import { Did, Say } from '../panes/PaneContents';

const FINDINGS = [
  {
    level: 'Critical',
    where: 'site.css:12',
    text: 'The cards still overflow at 320px.',
    fix: true,
  },
  {
    level: 'Important',
    where: 'chambers.html:8',
    text: 'The badge has no text for screen readers.',
    fix: true,
  },
  {
    level: 'Minor',
    where: 'site.css:9',
    text: 'The breakpoint could use the shared token.',
    fix: false,
  },
];

export const CouncilArt = () => (
  <div className="art art-council">
    <p className="art-head">
      <Users /> Council report
    </p>
    {FINDINGS.map(({ level, where, text, fix }) => (
      <div key={level} className="finding">
        <i className={fix ? 'finding-on' : ''}>{fix && <Check />}</i>
        <p>
          <b className={`finding-${level.toLowerCase()}`}>{level}</b> <code>{where}</code>
          <span>{text}</span>
        </p>
      </div>
    ))}
    <p className="art-button">Fix 2 findings</p>
  </div>
);

const CHATS = ['Chamber board', 'Tidy old worktrees', 'Update the footer'];

export const TerminalArt = () => (
  <div className="art art-terminal">
    <p className="art-prompt">
      <b>❯</b> visor chat
    </p>
    <div className="art-columns">
      <div>
        <b>Working</b>
        <span>Faster usage query</span>
        <b>test-chambers</b>
        {CHATS.map((chat, index) => (
          <span key={chat} className={index === 0 ? 'art-on' : ''}>
            {chat}
          </span>
        ))}
      </div>
      <div>
        <b className="art-you">Chell</b>
        <span>Give every chamber a status badge.</span>
        <b>Visor</b>
        <span>All 19 have one now, in teal like the rest.</span>
        <span className="art-quiet">Edit styles/site.css +9 -2</span>
        <span className="art-quiet">bun test 44 passed</span>
        <p className="art-input">
          Commit it
          <i className="type-cursor" />
        </p>
      </div>
    </div>
    <p className="art-status">
      <b>Opus 5.6</b> high <span>test-chambers</span>
    </p>
  </div>
);

export const TerminalChatArt = () => (
  <div className="art art-chat">
    <p className="art-switch">
      <span>Terminal</span>
      <b>Chat</b>
    </p>
    <Say by="You">Why does the turret count drift?</Say>
    <div className="handset-visor">
      <MascotMark size={20} />
      <p>Two listeners add the same turret. Keying them by id fixes it.</p>
    </div>
    <Did run="Edit turrets.ts" result="+6 -2" />
  </div>
);
