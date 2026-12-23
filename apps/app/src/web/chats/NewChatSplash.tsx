import { cssVars } from '@visor/shared/appearance/css-vars';
import { HOME_EYE } from '@visor/shared/layout/desktop-layout';
import type { Project } from '@visor/shared/projects/projects';
import type { EyeLook } from '@visor/ui/dither/eye-look';
import { MascotHero } from '@visor/ui/marks/MascotHero';
import type { FC } from 'react';

import { HomeOverview } from '~/web/home/HomeOverview';
import { TypedText } from '~/web/shared/TypedText';
import { useNeeds } from '~/web/tickets/needs-you';
import { useDots } from '~/web/window-dots/useDots';

import { ProjectIcon } from './projects/ProjectIcon';

const { least, most, small, across, down } = HOME_EYE;

const eyeRoom = cssVars({
  '--eye-least': `${least}px`,
  '--eye-most': `${most}px`,
  '--eye-small': `${small}px`,
  '--eye-across': `${across * 100}cqw`,
  '--eye-down': `${down * 100}cqh`,
});

const HomeMark: FC<{ look?: EyeLook; glows: boolean }> = ({ look, glows }) => (
  <MascotHero
    className="new-chat-mark"
    glows={glows}
    look={look}
    perked={useNeeds().all.length > 0}
  />
);

type NewChatSplashProps = { project?: Project; hello: string; still?: boolean; look?: EyeLook };

export const NewChatSplash: FC<NewChatSplashProps> = ({ project, hello, still, look }) => {
  const glows = useDots();

  return (
    <div className="new-chat-splash" style={eyeRoom}>
      {project ? (
        <MascotHero className="new-chat-mark" glows={glows} look={look} />
      ) : (
        <HomeMark glows={glows} look={look} />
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
};
