// oxlint-disable-next-line visor/comments -- Android generator carries these to Kotlin
/** Words both frame clients show. tools/generate.ts in apps/frame/android carries them to Kotlin as FrameCopy. */
export const FRAME_COPY = {
  allClear: 'All clear',
  nothingNeedsYou: 'Nothing needs you right now.',
  unlockAsksFirst: 'Unlocking asks first.',
  locksRightAway: 'Locks right away.',
  connectBeszel: 'Connect Beszel in Visor, Bot, Connectors.',
  serverGone: 'Beszel no longer reports this server.',
  connectImmich: 'Connect Immich in Visor’s Connectors to choose its photos here.',
  albumsFailed: 'Couldn’t reach Visor for the albums. Try again in a moment.',
  voiceFailed: "Couldn't start a voice satellite. Try again in a moment.",
  brightnessFailed: "Couldn't change the brightness. It stays as it was.",
  photosFailed: "Couldn't change the photos. They stay as they were.",
  changeFailed: (name: string) => `Couldn't change ${name}. It stays as it was.`,
  saveFailed: (name: string) => `Couldn't save ${name}. It's as it was.`,
  sendFailed: (name: string) => `Couldn't send that for ${name}. It's still waiting on you.`,
} as const;

export const FRAME_VOICE_LABELS = {
  idle: 'Visor answered',
  listening: 'Visor is listening',
  thinking: 'Visor is thinking',
  speaking: 'Visor is speaking',
} as const;
