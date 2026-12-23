import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { useBrowse } from '@visor/cli-shared/navigation/useBrowse';
import { useOpenLink } from '@visor/cli-shared/navigation/useOpenLink';
import { artifactPath } from '@visor/shared/chats/artifacts';
import { machineOf } from '@visor/shared/link/vm-address';
import { keyPage } from '@visor/shared/navigation/web-shell';
import { useRef } from 'react';

import { conversationActions } from '../backend/actions';
import { useFindLinked } from '../runs/useInstances';
import { useOpenThere } from '../runs/useOpenThere';
import { useChatStore } from '../screen/store';
import type { Card } from './cards';

export const useRetryHandOff = () => {
  const { chats } = useApp();
  const store = useChatStore();
  const run = useRun();
  const retrying = useRef(new Set<string>());

  return (id: string, withoutModel?: true) => {
    const { key = '' } = store.getState();
    const waiting = retrying.current;

    if (waiting.has(id)) return;

    waiting.add(id);

    run(() =>
      conversationActions(chats, key)
        .retryHandOff(id, withoutModel)
        .finally(() => waiting.delete(id)),
    );
  };
};

export const useOpenCard = () => {
  const { toast } = useToast();
  const store = useChatStore();
  const browse = useBrowse();
  const openLink = useOpenLink();
  const openThere = useOpenThere();
  const retry = useRetryHandOff();
  const run = useRun();
  const findLinked = useFindLinked();

  const openChat = ({ key, instance }: Extract<Card, { kind: 'chat' }>['chat']) => {
    const machine = instance && machineOf(instance.url);

    if (!machine) return store.getState().openChat(key);

    run(async () => {
      const linked = await findLinked(machine);

      if (linked) await openThere(linked, keyPage(key));
      else toast(`${instance.name} isn't linked to this one.`, 'info');
    });
  };

  return (card: Card) => {
    if (card.kind === 'failed') return retry(card.handOff.id);

    if (card.kind === 'link') return openLink(card.url);

    if (card.kind === 'chat') return openChat(card.chat);

    if (card.kind === 'artifact' && !card.deleted) {
      browse(artifactPath(store.getState().key ?? '', card.id));
    }
  };
};
