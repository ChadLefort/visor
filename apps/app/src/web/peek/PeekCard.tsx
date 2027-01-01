import { cssVars } from '@visor/shared/appearance/css-vars';
import type { FC, Ref } from 'react';

import { ChatPeek } from './ChatPeek';
import { IssuePeek } from './IssuePeek';
import { PeekContext } from './peek-context';
import { ProjectPeek } from './ProjectPeek';
import { PullPeek } from './PullPeek';
import { readSubject } from './subject';
import type { Peek } from './watch-rows';
import './assets/peek.css';

const PeekContent: FC<{ subject: string }> = ({ subject }) => {
  const read = readSubject(subject);

  switch (read?.kind) {
    case 'chat':
      return <ChatPeek chatKey={read.id} />;
    case 'pull':
      return <PullPeek id={read.id} />;
    case 'issue':
      return <IssuePeek issueKey={read.id} />;
    case 'project':
      return <ProjectPeek path={read.id} />;
    default:
      return null;
  }
};

const PeekKeys: FC = () => (
  <p className="peek-keys">
    <kbd>↩</kbd> Open <kbd>tab</kbd> Answer <kbd>esc</kbd> Close
  </p>
);

type PeekCardProps = {
  ref: Ref<HTMLElement>;
  peek: Peek;
  onClose: () => void;
  onSelect: (key: string) => void;
};

export const PeekCard: FC<PeekCardProps> = ({ ref, peek, onClose, onSelect }) => (
  <div
    className="peek-layer"
    style={cssVars({ '--peek-top': `${peek.top}px`, '--peek-left': `${peek.left}px` })}
  >
    <section ref={ref} className="peek" aria-label="Quick peek">
      <PeekContext
        value={{
          close: onClose,
          open: (key) => {
            onClose();
            onSelect(key);
          },
        }}
      >
        <PeekContent key={peek.subject} subject={peek.subject} />
      </PeekContext>
      {peek.held && <PeekKeys />}
    </section>
  </div>
);
