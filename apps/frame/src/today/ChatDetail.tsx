import type { FrameChat } from '@visor/shared/frame';
import { useEffect, useRef, useState } from 'react';

import { FrameRequestError } from '../data/api';
import { fetchChat, listenForChat, stopListening } from '../data/details-api';
import { showNotice, useFrame } from '../data/store';
import { DetailHeader } from '../home/DetailHeader';
import { Icon } from '../ui/Icon';
import { Sentinel } from '../ui/Sentinel';
import { InstanceBadge } from './InstanceBadge';
import { LinkCard } from './ItemModal';
import { type QrCode, qrFor } from './qr';
import { type OpenLink, Reply, type TappedLink } from './Reply';

/** How often an open conversation looks for new messages. */
const POLL_MS = 5000;

/** How long the bar says a satellite listens when Home Assistant never says it started. */
const LISTEN_MS = 60_000;

type Loaded = { chat?: FrameChat; gone?: boolean; failed?: boolean };

/**
 * A chat as Visor sends it to the frame, read again every few seconds while it shows. Visor answers
 * 404 once Today no longer lists it, and the screen says so.
 */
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

            // Today no longer lists it: no point asking again.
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

    const timer = setInterval(load, POLL_MS);

    load();

    return () => {
      abort.abort();
      clearInterval(timer);
    };
  }, [key]);

  return loaded;
};

type Listening = { satellite: string; voiceAt: string | undefined };

/**
 * The voice satellite listening for this chat: from Talk until Home Assistant's exchange ends (the
 * voice section changes and comes back to idle), Stop listening, or a minute without either.
 */
const useListen = (key: string) => {
  const voice = useFrame('voice');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState<Listening>();

  const over = listening !== undefined && voice?.phase === 'idle' && voice.at !== listening.voiceAt;

  if (over) setListening(undefined);

  useEffect(() => {
    if (!listening) return undefined;

    const timer = setTimeout(() => setListening(undefined), LISTEN_MS);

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
        showNotice("Couldn't start a voice satellite. Try again in a moment.");
      },
    );
  };

  const stop = () => {
    setListening(undefined);
    void stopListening(key).catch(() => undefined);
  };

  return { busy, satellite: listening?.satellite, listen, stop };
};

/** Visor's mark beside its messages: Sentinel, small. */
const Mark = ({ size = 36 }: { size?: number }) => (
  <span className="chat-mark">
    <Sentinel size={size} />
  </span>
);

type Message = FrameChat['messages'][number];

// The owner's on the right; Visor's answers beside its mark and a linked instance's report under its
// name and badge, on the left. Each from its markdown, as the app shows them.
const MessageRow = ({ message, onLink }: { message: Message; onLink: OpenLink }) => {
  if (message.from === 'owner')
    return (
      <li className="chat-owner">
        <Reply text={message.text} onLink={onLink} ground="bg" />
      </li>
    );

  if (!message.instance)
    return (
      <li className="chat-visor">
        <Mark />
        <Reply text={message.text} onLink={onLink} />
      </li>
    );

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

  // The latest message in view, as the conversation grows.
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

/** In place of a composer: the chat is read only here, and the Voice PE answers it. */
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
        <Sentinel size={40} />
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

/**
 * What's under the conversation: that the chat is gone, that it's on a linked instance and only
 * read here, or the bar that talks to it.
 */
const ChatFoot = ({
  chat,
  gone,
  talk,
}: {
  chat: FrameChat | undefined;
  gone: boolean | undefined;
  talk: ReturnType<typeof useListen>;
}) => {
  if (gone)
    return (
      <p className="chat-bar chat-gone">
        This chat finished or moved on, so the frame no longer shows it.
      </p>
    );

  // Voice answers only this Visor's chats, so one on a linked instance is only read here.
  if (chat?.on)
    return (
      <div className="chat-bar">
        <Icon name="lock" size={24} />
        <div className="chat-bar-text">
          <strong>Read only here</strong>
          <span>This chat is on {chat.on}. Answer it there.</span>
        </div>
      </div>
    );

  return <TalkBar {...talk} ready={chat !== undefined} />;
};

/**
 * A chat's header: its title, where it is and whether it waits, the badge of the linked instance
 * it's on before them, and Working while it runs.
 */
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

/**
 * A chat Today lists, read-only: its latest messages with their markdown, the owner's in bubbles on
 * the right, Visor's beside its mark and linked instances' reports under their badges, and a bar
 * that starts a voice satellite listening, whose request goes to this chat rather than the day's
 * Home Assistant chat.
 */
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
  // What a tapped link in a reply does: a modal with its QR code and address. The one place to
  // change it.
  const [link, setLink] = useState<TappedLink & { code: QrCode | undefined }>();

  // Encoded as the card opens, not as the chat draws, and kept for the next time it opens.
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
