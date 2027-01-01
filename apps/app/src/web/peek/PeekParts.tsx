import type { Project } from '@visor/shared/projects/projects';
import { Bone, skeleton } from '@visor/ui/feedback/Skeleton';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { use } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { ProjectIcon } from '~/web/chats/projects/ProjectIcon';
import { Markdown } from '~/web/shared/markdown/Markdown';

import { PeekContext } from './peek-context';

type PeekHeadingProps = {
  mark: ReactNode;
  title: string;
  project?: Project;
  facts: (string | undefined)[];
  children?: ReactNode;
};

export const PeekHeading: FC<PeekHeadingProps> = ({ mark, title, project, facts, children }) => (
  <header className="peek-heading">
    <span className="row-mark">{mark}</span>
    <h3>{title}</h3>
    <p className="peek-facts">
      {project && <ProjectIcon project={project} size={14} />}
      <span>{[project?.name, ...facts].filter(Boolean).join(' · ')}</span>
      {children}
    </p>
  </header>
);

export const PeekText: FC<{ text: string }> = ({ text }) => (
  <Markdown className="peek-text" text={text} />
);

type PeekReadProps = { error: Error | null };

export const PeekRead: FC<PeekReadProps> = ({ error }) =>
  error ? (
    <p className="peek-problem">{error.message}</p>
  ) : (
    <div className="peek-bones" {...skeleton('Loading')}>
      <Bone width="92%" />
      <Bone width="78%" />
      <Bone width="45%" />
    </div>
  );

export type PeekRow = {
  key: string;
  mark: ReactNode;
  title: string;
  provider?: string;
  note?: string;
  here: boolean;
};

export const PeekRows: FC<{ label: string; rows: readonly PeekRow[] }> = ({ label, rows }) => {
  const { open } = use(PeekContext);

  return (
    <div role="group" className="peek-rows" aria-label={label}>
      {rows.map(({ key, mark, title, provider, note, here }) => {
        const line = (
          <>
            <span className="row-mark">{mark}</span>
            <span className="peek-row-title">{title}</span>
            {note && <span className="mono">{note}</span>}
            {provider && <ProviderIcon provider={provider} size={13} />}
          </>
        );

        return here ? (
          <Button key={key} className="peek-row" onPress={() => open(key)}>
            {line}
          </Button>
        ) : (
          <div key={key} className="peek-row">
            {line}
          </div>
        );
      })}
    </div>
  );
};
