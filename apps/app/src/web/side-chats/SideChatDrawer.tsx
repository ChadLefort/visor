import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { isAppPage } from '@visor/shared/navigation/app-page';
import { errorText } from '@visor/ui/api';
import { IconButton, Modal } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Maximize2, X } from 'lucide-react';
import type { FC, MouseEvent } from 'react';
import { Dialog, ModalOverlay } from 'react-aria-components';

import { ArtifactsProvider } from '~/web/artifacts/ArtifactsContext';
import { ClaudeArtifactsProvider } from '~/web/artifacts/ClaudeArtifactCard';
import { openConversation } from '~/web/code/open-conversation';
import { Conversation } from '~/web/conversation/Conversation';
import { ConversationSkeleton } from '~/web/conversation/ConversationSkeleton';
import { ConversationMentions } from '~/web/conversation/mentions/conversation-mentions';
import { useLiveSnapshot } from '~/web/data/snapshots';
import { useConversationSeen } from '~/web/notifications/useConversationSeen';

import { closeSideChat } from './side-chat';
import '~/web/runs/assets/agent-sheet.css';
import './assets/side-chat.css';

const SideChatControls: FC<{ chatKey: string }> = ({ chatKey }) => {
  const navigate = useNavigate();
  const client = useQueryClient();

  return (
    <div className="side-chat-actions">
      <IconButton
        label="Open as a conversation"
        onPress={() => {
          closeSideChat();
          openConversation(navigate, client, chatKey);
        }}
      >
        <Maximize2 size={18} />
      </IconButton>
      <IconButton label="Close side chat" slot="close">
        <X size={18} />
      </IconButton>
    </div>
  );
};

const followInside = (event: MouseEvent, navigate: ReturnType<typeof useNavigate>) => {
  const { target } = event;
  const href = target instanceof Element ? target.closest('a')?.getAttribute('href') : undefined;

  if (!href || !isAppPage(href)) return;

  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }

  event.preventDefault();
  void navigate({ href });
};

type SideChatDrawerProps = { chatKey: string };

export const SideChatDrawer: FC<SideChatDrawerProps> = ({ chatKey }) => {
  const navigate = useNavigate();
  const snapshot = useLiveSnapshot(chatKey);
  const seen = useConversationSeen(snapshot.data);
  const data = snapshot.data;

  return (
    <ModalOverlay
      className="agent-sheet-overlay"
      isOpen
      isDismissable
      onOpenChange={(open) => {
        if (!open) closeSideChat();
      }}
    >
      <Modal className="agent-sheet side-chat">
        <Dialog
          ref={seen}
          className="agent-sheet-dialog"
          onClick={(event) => followInside(event, navigate)}
          aria-label={`Side chat: ${data?.ticket.summary ?? chatKey}`}
        >
          {snapshot.error && !data && (
            <ErrorNotice
              retry={() => {
                void snapshot.refetch();
              }}
            >
              {errorText(snapshot.error)}
            </ErrorNotice>
          )}
          {!data && !snapshot.error && (
            <ConversationSkeleton label="Opening the side chat" chat details={false} />
          )}
          {data && (
            <ArtifactsProvider ticketKey={chatKey} artifacts={data.artifacts ?? []}>
              <ClaudeArtifactsProvider artifacts={data.claudeArtifacts ?? []}>
                <ConversationMentions
                  value={{
                    ticketKey: chatKey,
                    handOffs: data.handOffs ?? [],
                    agents: data.agents ?? [],
                  }}
                >
                  <Conversation
                    snapshot={data}
                    title={data.ticket.summary}
                    controls={<SideChatControls chatKey={chatKey} />}
                  />
                </ConversationMentions>
              </ClaudeArtifactsProvider>
            </ArtifactsProvider>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};
