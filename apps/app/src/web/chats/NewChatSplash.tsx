import type { Project } from '@visor/shared/projects/projects';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import type { FC } from 'react';

import { HomeOverview } from '~/web/home/HomeOverview';
import { TypedText } from '~/web/shared/TypedText';

import { ProjectIcon } from './projects/ProjectIcon';

type NewChatSplashProps = { project?: Project; hello: string; still?: boolean };

export const NewChatSplash: FC<NewChatSplashProps> = ({ project, hello, still }) => (
  <div className="new-chat-splash">
    <MascotMark className="new-chat-mark" size={128} />
    <TypedText as="h1" id="new-chat-title" text={hello} still={still} />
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
