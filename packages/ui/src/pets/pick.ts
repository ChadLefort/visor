/**
 * The pets a working conversation shows in place of the spinner. Clawd and Copilot's helmet are
 * pixel art drawn by the owner's Herdr pets mod (`make-clawd.mjs`); the Codex buddy is cut from the
 * Mascotti Codex Buddies sheet the owner supplied.
 */
const PETS = {
  claude: {
    name: 'Clawd',
    match: /anthropic|claude/,
    variants: [
      'typing',
      'coffee',
      'thinking',
      'walking',
      'cheering',
      'wizard',
      'builder',
      'detective',
    ],
  },
  codex: {
    name: 'Codex',
    match: /openai|codex/,
    variants: ['typing', 'thinking', 'walking', 'waving', 'cheering'],
  },
  copilot: {
    name: 'Copilot',
    match: /copilot/,
    // Only ever a head, so it has the one pet.
    variants: ['flying'],
  },
} as const;

export type PetFamily = keyof typeof PETS;

export type Pet = {
  [F in PetFamily]: { family: F; variant: (typeof PETS)[F]['variants'][number] };
}[PetFamily];

const TITLES: Record<Pet['variant'], string> = {
  typing: 'typing away',
  coffee: 'on a coffee break',
  thinking: 'deep in thought',
  walking: 'on the move',
  cheering: 'cheering',
  wizard: 'the wizard',
  builder: 'the builder',
  detective: 'the detective',
  waving: 'waving',
  flying: 'flying high',
};

export const petTitle = ({ family, variant }: Pet) => `${PETS[family].name} ${TITLES[variant]}`;

const PET_FAMILIES = Object.keys(PETS) as PetFamily[];

const familyOf = (provider: string | undefined) =>
  PET_FAMILIES.find((name) => provider && PETS[name].match.test(provider));

/** What a model is doing before its answer shows: thinking it over, or yet to start. */
export type PetMood = 'thinking' | 'waiting';

// Clawd and Codex each think their own way and pace while they wait; Copilot only flies.
const MOODS: { [F in PetFamily]: Record<PetMood, Extract<Pet, { family: F }>['variant']> } = {
  claude: { thinking: 'thinking', waiting: 'walking' },
  codex: { thinking: 'thinking', waiting: 'walking' },
  copilot: { thinking: 'flying', waiting: 'flying' },
};

/** The pet a conversation shows while its model thinks or is on its way, the family's own for that. */
export const moodPet = (provider: string | undefined, mood: PetMood): Pet | undefined => {
  const family = familyOf(provider);

  return family && ({ family, variant: MOODS[family][mood] } as Pet);
};

/**
 * The pet for a working conversation, the same one each time for the same key so a row doesn't
 * change pets as the list refreshes. A provider with no pet keeps the spinner.
 */
export const petFor = (provider: string | undefined, key: string): Pet | undefined => {
  const family = familyOf(provider);

  if (!family) return undefined;

  // FNV-1a, which spreads short keys like ticket numbers well enough for a handful of pets.
  let hash = 2166136261;

  for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);

  const variants = PETS[family].variants;

  return { family, variant: variants[(hash >>> 0) % variants.length] } as Pet;
};
