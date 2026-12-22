import { artifactNote, savedArtifact } from '@visor/shared/chats/artifacts';
import type { ArtifactSummary } from '@visor/shared/chats/artifacts';
import { startedChat } from '@visor/shared/chats/chats';
import type { HandOff } from '@visor/shared/chats/hand-offs';
import type { Message } from '@visor/shared/chats/transcript';
import { parseVoiceMessage } from '@visor/shared/speech/speech';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { toolOutputText } from '@visor/shared/tools/tool-output';

type StartedChat = NonNullable<ReturnType<typeof startedChat>>;

export type Card =
  | { kind: 'failed'; handOff: HandOff }
  | { kind: 'chat'; chat: StartedChat }
  | { kind: 'artifact'; id: string; title: string; about: string; deleted: boolean }
  | { kind: 'link'; title: string; url: string }
  | { kind: 'voice'; words: string };

type PlacedCard = { id: string; card: Card };

export const toolCard = (
  { toolName, toolPhase, text }: Message,
  artifacts: readonly ArtifactSummary[],
): Card | undefined => {
  if (toolName === TOOL_NAMES.create_artifact) {
    const saved = savedArtifact(text);

    if (!saved) return undefined;

    const { id, title, version } = saved;
    const summary = artifacts.find((artifact) => artifact.id === id);

    return {
      kind: 'artifact',
      id,
      title,
      about: summary ? artifactNote(summary.kind, version) : 'Deleted',
      deleted: !summary,
    };
  }

  if (toolPhase !== 'result') return undefined;

  if (toolName === TOOL_NAMES.hand_off) {
    const chat = startedChat(toolOutputText(text));

    return chat && { kind: 'chat', chat };
  }

  const voice =
    toolName === TOOL_NAMES.voice_note ? parseVoiceMessage(toolOutputText(text)) : undefined;

  return voice && { kind: 'voice', words: voice.words };
};

export const linkCards = ({ id, artifacts = [] }: Message): PlacedCard[] =>
  artifacts.map(({ id: artifact, title, url }) => ({
    id: `link-${id}-${artifact}`,
    card: { kind: 'link', title, url },
  }));

const handOffCard = (handOff: HandOff): Card => {
  const { status, chat, instance, continued } = handOff;

  return status === 'started' && chat
    ? { kind: 'chat', chat: { ...chat, instance, continued } }
    : { kind: 'failed', handOff };
};

export const handOffCards = (
  { sendOutcome }: Message,
  handOffs: readonly HandOff[],
): PlacedCard[] =>
  (sendOutcome?.ids ?? []).flatMap((id) => {
    const handOff = handOffs.find((each) => each.id === id);

    return handOff ? [{ id: `hand-off-${id}`, card: handOffCard(handOff) }] : [];
  });

export const cardOpens = (card: Card) =>
  card.kind === 'artifact' ? !card.deleted : card.kind !== 'voice';
