import { MascotMark } from '@visor/ui/marks/MascotMark';
import { ArrowUp, FileCode, MousePointerClick, SquareTerminal } from 'lucide-react';
import type { ReactNode } from 'react';

export const Say = ({ by, children }: { by: 'You' | 'Visor'; children: ReactNode }) => (
  <div className="say">
    {by === 'Visor' ? <MascotMark size={20} /> : <i className="say-you">CJ</i>}
    <div>
      <b>{by === 'Visor' ? 'Visor' : 'Chell'}</b>
      <p>{children}</p>
    </div>
  </div>
);

export const Did = ({ run, result }: { run: string; result: string }) => (
  <p className="did">
    {run.startsWith('Edit') ? <FileCode /> : <SquareTerminal />}
    <span>{run}</span>
    <em>{result}</em>
  </p>
);

export const Reply = ({ children }: { children?: ReactNode }) => (
  <div className="reply">
    <span>{children ?? 'Reply to Visor'}</span>
    <i>
      <ArrowUp />
    </i>
  </div>
);

export const BoardChat = ({ picked }: { picked: boolean }) => (
  <>
    <Say by="You">The chamber board runs off the side on a phone.</Say>
    <Say by="Visor">It’s the fixed card width. I’ll stack them in one column below 720px.</Say>
    <Did run="Edit styles/site.css" result="+14 -3" />
    <Did run="bun test" result="42 passed" />
    <Say by="Visor">Done. Chambers in test come first now.</Say>
    <Reply>
      {picked ? (
        <>
          <span className="picked">
            <MousePointerClick /> div.chamber
          </span>{' '}
          Make this one stand out
        </>
      ) : undefined}
    </Reply>
  </>
);

export const WorktreeChat = () => (
  <>
    <Say by="You">Clean up the worktrees I’m done with.</Say>
    <Say by="Visor">Nine are merged with nothing left in them. I’ll keep the other four.</Say>
    <Did run="git worktree remove" result="9 removed" />
    <Reply />
  </>
);

export const UsageChat = () => (
  <>
    <Say by="You">Why is the usage page slow?</Say>
    <Say by="Visor">It reads every message to add up one day. A daily total fixes that.</Say>
    <Did run="Edit usage/daily.ts" result="+31 -8" />
    <Reply />
  </>
);

export const BenchTerminal = () => (
  <pre className="bench">
    <b>❯</b> bun run bench usage{'\n\n'}
    before <em>900 ms</em>
    {'\n'}
    after <strong>38 ms</strong>
    {'\n\n'}
    <b>❯</b> <i className="type-cursor" />
  </pre>
);

const CHAMBERS = [
  { name: 'Chamber 04', state: 'In test', tone: 'good' },
  { name: 'Chamber 07', state: 'Being cleaned', tone: 'quiet' },
  { name: 'Chamber 09', state: 'Cake missing', tone: 'bad' },
  { name: 'Chamber 11', state: 'Ready', tone: 'good' },
];

export const ChamberPage = ({ picked }: { picked: boolean }) => (
  <div className="chamber-page">
    <b>Chamber status</b>
    <ul>
      {CHAMBERS.map(({ name, state, tone }) => (
        <li
          key={name}
          className={picked && name === 'Chamber 07' ? 'chamber chamber-picked' : 'chamber'}
        >
          <b>{name}</b>
          <span className={`chamber-${tone}`}>{state}</span>
        </li>
      ))}
    </ul>
  </div>
);
