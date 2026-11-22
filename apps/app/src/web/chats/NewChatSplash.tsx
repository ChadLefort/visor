import type { Project } from '@visor/shared/types';
import { SentinelMark } from '@visor/ui/SentinelMark';
import { type FC, useEffect, useState } from 'react';

import { HomeOverview } from '@/web/home/HomeOverview';
import { TypedText } from '@/web/shared/TypedText';

import { ProjectIcon } from './projects/ProjectIcon';

type NewChatSplashProps = { project?: Project; hello: string };

// The greeting types out the first time it shows after the page loads, then stands still.
let greeted = false;

const useGreeted = () => {
  const [still] = useState(() => greeted);

  useEffect(() => {
    greeted = true;
  }, []);

  return still;
};

export const NewChatSplash: FC<NewChatSplashProps> = ({ project, hello }) => (
  <div className="new-chat-splash">
    <SentinelMark className="new-chat-mark" size={128} />
    <TypedText as="h1" id="new-chat-title" text={hello} still={useGreeted()} />
    {project && <p className="new-chat-intro">What are we working on in {project.name}?</p>}
    {project && (
      <div className="new-chat-options">
        <span className="new-chat-project mono" title={project.path}>
          <ProjectIcon project={project} size={16} />
          <span className="new-chat-project-path">{project.path}</span>
        </span>
      </div>
    )}
    {!project && <HomeOverview />}
  </div>
);
