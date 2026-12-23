import type { Project } from '@visor/shared/projects/projects';
import type { EyeLook } from '@visor/ui/dither/eye-look';
import { MascotHero } from '@visor/ui/marks/MascotHero';
import type { FC } from 'react';

import { HomeOverview } from '~/web/home/HomeOverview';
import { TypedText } from '~/web/shared/TypedText';
import { useNeeds } from '~/web/tickets/needs-you';

import { ProjectIcon } from './projects/ProjectIcon';

const MARK = 128;

const HomeMark: FC<{ look?: EyeLook }> = ({ look }) => (
  <MascotHero
    className="new-chat-mark"
    size={MARK}
    look={look}
    perked={useNeeds().all.length > 0}
  />
);

type NewChatSplashProps = { project?: Project; hello: string; still?: boolean; look?: EyeLook };

export const NewChatSplash: FC<NewChatSplashProps> = ({ project, hello, still, look }) => (
  <div className="new-chat-splash">
    {project ? (
      <MascotHero className="new-chat-mark" size={MARK} look={look} />
    ) : (
      <HomeMark look={look} />
    )}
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
