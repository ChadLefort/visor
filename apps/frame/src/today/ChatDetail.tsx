import { FRAME_CHAT } from '@visor/shared/frame/frame';
import type { FrameChat } from '@visor/shared/frame/frame';
import { FRAME_COPY } from '@visor/shared/frame/frame-copy';
import { useEffect, useRef, useState } from 'react';

import { FrameRequestError } from '../data/api';
import { fetchChat, listenForChat, stopListening } from '../data/details-api';
import { showNotice, useFrame } from '../data/store';
import { DetailHeader } from '../home/DetailHeader';
import { Icon } from '../ui/Icon';
import { Mascot } from '../ui/Mascot';
import { InstanceBadge } from './InstanceBadge';
import { LinkCard } from './ItemModal';
import { qrFor } from './qr';
import type { QrCode } from './qr';
import { Reply } from './Reply';
import type { OpenLink, TappedLink } from './Reply';

type Loaded = { chat?: FrameChat; gone?: boolean; failed?: boolean };

const useChat = (key: string) => {
  const [loaded, setLoaded] = useState<Loaded>({});

  useEffect(() => {
    const abort = new AbortController();
    let reading = false;

    const load = () => {
      if (reading) return;

      reading = true;
      void fetchChat(key, abort.signal)
        .then(
          (chat) => setLoaded({ chat }),
          (error: unknown) => {
            if (abort.signal.aborted) return;

            if (error instanceof FrameRequestError && error.status === 404) {
              clearInterval(timer);
              setLoaded((current) => ({ ...current, gone: true }));

              return;
            }

            setLoaded((current) => ({ ...current, failed: true }));
          },
        )
        .finally(() => {
          reading = false;
        });
    };

    const timer = setInterval(load, FRAME_CHAT.pollMs);

    load();

    return () => {
      abort.abort();
      clearInterval(timer);
    };
  }, [key]);

  return loaded;
};

type Listening = { satellite: string; voiceAt: string | undefined };

const useListen = (key: string) => {
  const voice = useFrame('voice');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState<Listening>();

  const over = listening !== undefined && voice?.phase === 'idle' && voice.at !== listening.voiceAt;

  if (over) setListening(undefined);

  useEffect(() => {
    if (!listening) return undefined;

    const timer = setTimeout(() => setListening(undefined), FRAME_CHAT.listenMs);

    return () => clearTimeout(timer);
  }, [listening]);

  const listen = () => {
    setBusy(true);
    void listenForChat(key).then(
      ({ satellite }) => {
        setBusy(false);
        setListening({ satellite, voiceAt: voice?.at });
      },
      () => {
        setBusy(false);
        showNotice(FRAME_COPY.voiceFailed);
      },
    );
  };

  const stop = () => {
    setListening(undefined);
    void stopListening(key).catch(() => undefined);
  };

  return { busy, satellite: listening?.satellite, listen, stop };
};

const Mark = ({ size = 36 }: { size?: number }) => (
  <span className="chat-mark">
    <Mascot size={size} />
  </span>
);

type Message = FrameChat['messages'][number];

const MessageRow = ({ message, onLink }: { message: Message; onLink: OpenLink }) => {
  if (message.from === 'owner') {
    return (
      <li className="chat-owner">
        <Reply text={message.text} onLink={onLink} ground="bg" />
      </li>
    );
  }

  if (!message.instance) {
    return (
      <li className="chat-visor">
        <Mark />
        <Reply text={message.text} onLink={onLink} />
      </li>
    );
  }

  return (
    <li className="chat-visor">
      <InstanceBadge instance={message.instance} />
      <div>
        <strong className="chat-from">{message.instance.name}</strong>
        <Reply text={message.text} onLink={onLink} />
      </div>
    </li>
  );
};

const Messages = ({
  chat,
  listening,
  onLink,
}: {
  chat: FrameChat;
  listening: boolean;
  onLink: OpenLink;
}) => {
  const list = useRef<HTMLOListElement>(null);
  const last = chat.messages.at(-1)?.id;

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [last, listening]);

  return (
    <ol ref={list} className="chat-messages" role="log" aria-label="Conversation">
      {chat.messages.map((message) => (
        <MessageRow key={message.id} message={message} onLink={onLink} />
      ))}
      {!chat.messages.length && <li className="chat-quiet">No messages yet.</li>}
      {listening && <li className="chat-owner is-listening">Listening…</li>}
    </ol>
  );
};

const TalkBar = ({
  ready,
  busy,
  satellite,
  listen,
  stop,
}: ReturnType<typeof useListen> & { ready: boolean }) =>
  satellite ? (
    <div className="chat-bar is-listening" role="status">
      <span className="chat-ring">
        <Mascot size={40} />
      </span>
      <div className="chat-bar-text">
        <strong>Listening on {satellite}</strong>
        <span>Say your reply…</span>
      </div>
      <button type="button" className="button chat-bar-button" onClick={stop}>
        Stop listening
      </button>
    </div>
  ) : (
    <div className="chat-bar">
      <Icon name="lock" size={24} />
      <div className="chat-bar-text">
        <strong>Read only here</strong>
        <span>Talk about it, and the Voice PE listens. What you say goes to this chat.</span>
      </div>
      <button
        type="button"
        className="button is-primary chat-bar-button"
        disabled={busy || !ready}
        onClick={listen}
      >
        <Icon name="mic" size={24} />
        Talk about it
      </button>
    </div>
  );

const ChatFoot = ({
  chat,
  gone,
  talk,
}: {
  chat: FrameChat | undefined;
  gone: boolean | undefined;
  talk: ReturnType<typeof useListen>;
}) => {
  if (gone) {
    return (
      <p className="chat-bar chat-gone">
        This chat finished or moved on, so the frame no longer shows it.
      </p>
    );
  }

  // Voice answers only this Visor's chats, so one on a linked instance is only read here.
  if (chat?.on) {
    return (
      <div className="chat-bar">
        <Icon name="lock" size={24} />
        <div className="chat-bar-text">
          <strong>Read only here</strong>
          <span>This chat is on {chat.on}. Answer it there.</span>
        </div>
      </div>
    );
  }

  return <TalkBar {...talk} ready={chat !== undefined} />;
};

const ChatHeader = ({
  chat,
  gone,
  back,
  onBack,
}: {
  chat: FrameChat | undefined;
  gone: boolean | undefined;
  back: string;
  onBack: () => void;
}) => {
  const state = gone ? 'No longer on Today' : chat && (chat.running ? undefined : 'Waiting on you');
  const subtitle = [chat?.on && !gone && `On ${chat.on}`, state].filter(Boolean).join(' · ');

  return (
    <DetailHeader
      title={chat?.title ?? 'Chat'}
      subtitle={subtitle}
      mark={chat?.instance && !gone && <InstanceBadge instance={chat.instance} />}
      back={back}
      onBack={onBack}
    >
      {chat?.running && !gone && (
        <span className="chat-working">
          <span className="dot is-accent" />
          Working
        </span>
      )}
    </DetailHeader>
  );
};

export const ChatDetail = ({
  chat: key,
  back,
  onBack,
}: {
  chat: string;
  back: string;
  onBack: () => void;
}) => {
  const { chat, gone, failed } = useChat(key);
  const talk = useListen(key);
  const [link, setLink] = useState<TappedLink & { code: QrCode | undefined }>();

  const openLink: OpenLink = (tapped) => setLink({ ...tapped, code: qrFor(tapped.href) });

  return (
    <div className="detail chat-screen">
      <ChatHeader chat={chat} gone={gone} back={back} onBack={onBack} />
      <div className="chat-body">
        {chat ? (
          <Messages
            chat={chat}
            listening={talk.satellite !== undefined && !gone}
            onLink={openLink}
          />
        ) : (
          !gone && (
            <p className="chat-quiet">
              {failed ? "Visor didn't answer. Trying again." : 'Loading the conversation…'}
            </p>
          )
        )}
        <ChatFoot chat={chat} gone={gone} talk={talk} />
      </div>
      {link && <LinkCard {...link} onClose={() => setLink(undefined)} />}
    </div>
  );
};
