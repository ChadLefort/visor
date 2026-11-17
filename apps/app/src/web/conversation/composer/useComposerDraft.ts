import { useMutation, useQueryClient } from '@tanstack/react-query';
import { pickMessage } from '@visor/shared/browser-pick';
import type { CodeComment } from '@visor/shared/code/comments';
import {
  conversationFolder,
  type FileMention,
  FileMentionsSchema,
} from '@visor/shared/code/file-mentions';
import type { RestoredMessage } from '@visor/shared/conversation';
import type { HandOffInput } from '@visor/shared/hand-offs';
import {
  type ImageAttachment,
  ImageAttachmentsSchema,
  MAX_IMAGES,
} from '@visor/shared/images/attachments';
import type { MessageMentions } from '@visor/shared/mentions';
import type { AgentSettings, Ticket } from '@visor/shared/types';
import { type UploadedFile, UploadedFileSchema, withFiles } from '@visor/shared/uploads';
import { call } from '@visor/ui/api';
import { hasFields, isRecordOf, latest, persistedStore } from '@visor/ui/state/persisted';
import { type RefObject, type SetStateAction, useEffect, useRef, useState } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { useAuthenticated } from '@/web/auth/queries';
import { composePick } from '@/web/browser/compose';
import { type PendingPick, pendingPicks, removePick } from '@/web/browser/picks';
import { conversation, keyed } from '@/web/data/conversations';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { assertFitsMessage, feedbackMessage } from '@/web/shared/review/feedback';
import { markFeedbackSent, waitingFeedback } from '@/web/shared/review/waiting-feedback';

import { mentionedFiles } from '../mentions/useMentionMenu';
import { quotedMessage, useMessageQuote } from '../QuoteContext';
import { useShellDraft } from '../shell-commands';

export type Message = {
  content: string;
  requestId: string;
  images: ImageAttachment[];
  /** Saved files, listed after the text. */
  files?: UploadedFile[];
  fileMentions?: FileMention[];
  /** Picked out of the browser pane: each sends its screenshot and its details. */
  picks?: PendingPick[];
  /** From the Code view: each follows the text with where it came from. */
  snippets?: CodeComment[];
  /** Comments from the diff, which make this a review with the text as its note. */
  review?: { note: string; comments: CodeComment[] };
  /** The model a mention picked, which the conversation switches to first. */
  agent?: AgentSettings;
  /** The linked instances it mentions, which Visor hands it to as it's sent. */
  handOff?: HandOffInput;
  /** Models and subagents it names in passing, for the agent. */
  mentions?: MessageMentions;
  /** What the box held as it sent, which comes back if the send fails. */
  draft?: Stash;
};

const StashSchema = z.object({
  content: z.string(),
  images: ImageAttachmentsSchema,
  files: z.array(UploadedFileSchema),
  fileMentions: FileMentionsSchema,
});

type Stash = z.infer<typeof StashSchema>;

type Stashes = { drafts: Record<string, Stash> };

const isStash = (value: unknown): value is Stash => StashSchema.safeParse(value).success;

// One parked draft per conversation, images and all, so IndexedDB rather than localStorage.
export const stashes = persistedStore<Stashes>({
  key: 'visor:composer:stash',
  storage: 'indexeddb',
  defaults: { drafts: {} },
  accept: (value): value is Stashes =>
    hasFields<Stashes>(value, { drafts: (field) => isRecordOf(field, isStash) }),
});

// A conversation's stash, and everyone else's without it.
const takeStash = (ticketKey: string) => {
  const { drafts } = latest(stashes);

  return {
    parked: Object.hasOwn(drafts, ticketKey) ? drafts[ticketKey] : undefined,
    others: Object.fromEntries(Object.entries(drafts).filter(([key]) => key !== ticketKey)),
  };
};

// Each pick's screenshot, outlined and marked up, joins the images; its details follow the text.
const withPicks = async ({
  content,
  images,
  files = [],
  picks = [],
  snippets = [],
  review,
}: Message) => {
  if (images.length + picks.length > MAX_IMAGES)
    throw new Error(`Send up to ${MAX_IMAGES} images and picks at once.`);

  return {
    content: [
      withFiles(
        feedbackMessage({
          typed: content,
          note: review?.note,
          comments: review?.comments,
          snippets,
        }),
        files,
      ),
      ...picks.map(({ pick }) => pickMessage(pick)),
    ]
      .filter(Boolean)
      .join('\n\n'),
    images: [
      ...images,
      ...(await Promise.all(picks.map(({ pick, marks }) => composePick(pick, marks)))),
    ],
  };
};

const prepareSubmission = async (message: Message, quoted?: string) => {
  const { content, images } = await withPicks(message);

  assertFitsMessage(content);

  return {
    message,
    quoted,
    body: {
      requestId: message.requestId,
      images,
      fileMentions: message.fileMentions,
      ...(message.agent ? { agent: message.agent } : {}),
      ...(message.handOff ? { handOff: message.handOff } : {}),
      ...(message.mentions ? { mentions: message.mentions } : {}),
      content: quoted ? quotedMessage(quoted, content) : content,
    },
  };
};

// What a report's Fix writes goes in front of the draft, which keeps what the owner had typed.
const useComposerWrites = (
  setContent: (next: SetStateAction<string>) => void,
  requestId: RefObject<string | undefined>,
) => {
  const onWrite = useMessageQuote()?.onWrite;

  useEffect(
    () =>
      onWrite?.((text) => {
        setContent((current) => [text, current].filter(Boolean).join('\n\n'));
        requestId.current = undefined;
      }),
    [onWrite, setContent, requestId],
  );
};

export const useComposerDraft = (ticket: Ticket) => {
  const ticketKey = ticket.key;
  const folder = conversationFolder(ticket);
  const summary = ticket.summary;
  const authenticated = useAuthenticated();
  const [content, setContent] = useState('');
  const shell = useShellDraft(ticketKey, authenticated, setContent);
  const [images, setImages] = useState<ImageAttachment[]>([]);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [fileMentions, setFileMentions] = useState<FileMention[]>([]);
  const stashed = useStore(stashes, (state) => Object.hasOwn(state.drafts, ticketKey));
  const requestId = useRef<string | undefined>(undefined);
  const prepared = useRef<Awaited<ReturnType<typeof prepareSubmission>> | undefined>(undefined);
  const client = useQueryClient();
  const quote = useMessageQuote();

  useComposerWrites(setContent, requestId);

  const putBack = (draft: Stash) => {
    setContent((current) => [draft.content, current].filter(Boolean).join('\n\n'));
    setImages((current) => [...draft.images, ...current]);
    setFiles((current) => [...draft.files, ...current]);
    setFileMentions((current) => [...draft.fileMentions, ...current]);
  };

  const send = useMutation({
    retry: false,
    mutationFn: async (message: Message) => {
      // A lost typed response must keep its payload even when an independent voice send succeeds.
      const submission =
        message.requestId === requestId.current &&
        prepared.current?.message.requestId === message.requestId
          ? prepared.current
          : await prepareSubmission(message, quote?.quote);

      if (message.requestId === requestId.current) prepared.current = submission;

      await call(
        conversation.messages.$post({
          ...keyed(ticketKey),
          json: submission.body,
        }),
      );

      return submission;
    },
    // Only what this message carried is cleared, so a voice message or anything attached while
    // it sent stays in the draft.
    onSuccess: ({
      quoted,
      message: {
        requestId: sentId,
        images: sentImages,
        files: sentFiles = [],
        fileMentions: sentMentions = [],
        picks,
        snippets,
        review,
      },
    }) => {
      const carried = new Set<unknown>([...sentImages, ...sentFiles, ...sentMentions]);

      setImages((current) => current.filter((image) => !carried.has(image)));
      setFiles((current) => current.filter((file) => !carried.has(file)));
      setFileMentions((current) => current.filter((file) => !carried.has(file)));

      if (quoted && quote?.quote === quoted) quote.clear();

      for (const pick of picks ?? []) removePick(ticketKey, pick.id);

      markFeedbackSent(folder, { key: ticketKey, summary }, { snippets, review });

      if (prepared.current?.message.requestId === sentId) prepared.current = undefined;

      if (requestId.current === sentId) requestId.current = undefined;
    },
    // Here rather than on the call, which a later send, like a voice note, replaces.
    onError: (_error, { draft }) => {
      if (draft) putBack(draft);
    },
    onSettled: () => {
      void refreshDashboard(client, { conversation: ticketKey, streamed: true });
    },
  });

  // A message sent from the box brings the stash back, beside anything added while it sent.
  const unstash = () => {
    const { parked, others } = takeStash(ticketKey);

    if (!parked) return;

    stashes.setState({ drafts: others });
    setContent((current) => [current, parked.content].filter(Boolean).join('\n\n'));
    setImages((current) => [...current, ...parked.images]);
    setFiles((current) => [...current, ...parked.files]);
    setFileMentions((current) => [...current, ...parked.fileMentions]);
    requestId.current = undefined;
  };

  const deliver = (text: string, intent: Pick<Message, 'agent' | 'handOff' | 'mentions'> = {}) => {
    const picks = pendingPicks(ticketKey);
    const { snippets, review } = waitingFeedback(folder, ticketKey);
    // A file goes only while its chip is still in the text, so the text has something in it.
    const mentioned = mentionedFiles(text, fileMentions);
    const attached = images.length + files.length;

    if (
      (!text && !attached && !picks.length && !snippets.length && !review?.comments.length) ||
      send.isPending ||
      !authenticated
    )
      return;

    if (!requestId.current) requestId.current = crypto.randomUUID();

    // The box empties as it sends, so anything typed meanwhile is a new draft; a failed send comes
    // back in front of it.
    const draft = { content, images, files, fileMentions };

    setContent('');
    setImages([]);
    setFiles([]);
    setFileMentions([]);
    send.mutate(
      {
        content: text,
        requestId: requestId.current,
        images,
        files,
        fileMentions: mentioned,
        picks,
        snippets,
        review,
        ...intent,
        draft,
      },
      { onSuccess: unstash },
    );
  };

  const changeContent = (value: string) => {
    setContent(value);
    requestId.current = undefined;
  };

  const changeImages = (next: SetStateAction<ImageAttachment[]>) => {
    setImages(next);
    requestId.current = undefined;
  };

  const changeFiles = (next: SetStateAction<UploadedFile[]>) => {
    setFiles(next);
    requestId.current = undefined;
  };

  const changeFileMentions = (next: SetStateAction<FileMention[]>) => {
    setFileMentions(next);
    requestId.current = undefined;
  };

  // Swaps the draft and the stash, so it parks a draft, brings one back, or trades them.
  const stash = () => {
    const { parked, others } = takeStash(ticketKey);
    const empty = !content.trim() && !images.length && !files.length;

    if (!parked && empty) return;

    stashes.setState({
      drafts: empty ? others : { ...others, [ticketKey]: { content, images, files, fileMentions } },
    });
    setContent(parked?.content ?? '');
    setImages(parked?.images ?? []);
    setFiles(parked?.files ?? []);
    setFileMentions(parked?.fileMentions ?? []);
    requestId.current = undefined;
  };

  const restore = (message: RestoredMessage) => {
    setContent((current) => [current, message.content].filter(Boolean).join('\n\n'));
    setImages((current) => [...current, ...message.images]);
    requestId.current = undefined;
    quote?.focusComposer();
  };

  return {
    ...shell,
    authenticated,
    stashed,
    stash,
    unstash,
    restore,
    putBack,
    content,
    images,
    files,
    fileMentions,
    send,
    deliver,
    changeContent,
    changeImages,
    changeFiles,
    changeFileMentions,
  };
};
