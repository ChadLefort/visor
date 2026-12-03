import type { Mention } from '@visor/shared/composer/mentions';
import { Cpu } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { mentionKind } from './mention-kinds';

import './assets/mentions.css';

type MentionFrameProps = {
  kind: string;
  agent?: boolean;
  color?: string;
  title?: string;
  mark: ReactNode;
  name: ReactNode;
  after?: ReactNode;
};

const MentionFrame: FC<MentionFrameProps> = ({ kind, agent, color, title, mark, name, after }) => (
  <span
    className={agent ? 'inline-mention agent-identity' : 'inline-mention'}
    data-mention={kind}
    data-color={color}
    title={title}
  >
    {mark}
    <span className="inline-mention-name">{name}</span>
    {after}
  </span>
);

type InlineMentionProps = { mention: Mention; inMenu?: boolean };

export const InlineMention: FC<InlineMentionProps> = ({ mention, inMenu = false }) => {
  const kind = mentionKind(mention);

  return (
    <MentionFrame
      kind={mention.kind}
      agent={kind.agent}
      color={kind.color?.(mention)}
      title={kind.title(mention)}
      mark={kind.mark(mention, inMenu)}
      name={kind.name(mention, inMenu)}
      after={kind.after?.(mention)}
    />
  );
};

export const OwnModelIdentity: FC = () => (
  <MentionFrame kind="own-model" mark={<Cpu size={14} aria-hidden="true" />} name="Its own model" />
);
