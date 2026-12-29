import { API_PATHS } from '@visor/shared/api/api-paths';
import { chatOffer } from '@visor/shared/link-picker/offer';

import { useTodos } from '../backend/live';
import { LinkSearch } from '../link-picker/LinkSearch';
import { AgentPickers } from '../pickers/AgentPickers';
import { useChat } from '../screen/store';
import type { ChatPlace } from '../sidebar/place';
import type { NewChat } from './useNewChat';
import { WherePicker } from './WherePicker';

type StartPickersProps = { place: ChatPlace; chat: NewChat };

const StartLinks = ({ links }: Pick<NewChat, 'links'>) => {
  const open = useChat((state) => state.open);

  return (
    <LinkSearch
      offer={chatOffer(useTodos())}
      linked={links.linked}
      onLink={links.link}
      onUnlink={links.unlink}
      onLeave={() => open()}
    />
  );
};

export const StartPickers = ({ place, chat }: StartPickersProps) => {
  const overlay = useChat((state) => state.overlay);
  const { agent, choose, links } = chat;

  if (overlay === 'where') return <WherePicker launch={place} chat={chat} />;

  if (overlay === 'start-question') return chat.question;

  if (overlay === 'link') return <StartLinks links={links} />;

  return (
    agent && <AgentPickers current={agent} catalog={API_PATHS.availableModels} onChoose={choose} />
  );
};
