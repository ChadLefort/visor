import { objectKeys } from '@visor/shared/object-keys';

import { providerMarkName } from '../marks/provider-marks';

/**
 * The pets a working conversation shows in place of the spinner. Clawd and Copilot's helmet are
 * pixel art drawn by the owner's Herdr pets mod (`make-clawd.mjs`); the Codex buddy is OpenAI's own
 * Codex companion art, cropped from the sprite sheet the Codex app downloads. None is licensed by
 * its owner: THIRD-PARTY-NOTICES.md says so.
 */
const PETS = {
  claude: {
    name: 'Clawd',
    marks: ['ClaudeCode', 'Claude'],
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
    marks: ['OpenAI'],
    variants: ['typing', 'thinking', 'walking', 'waving', 'cheering'],
  },
  copilot: {
    name: 'Copilot',
    marks: ['Github'],
    variants: ['flying'],
  },
} as const;

export type PetFamily = keyof typeof PETS;

type PetOf<F extends PetFamily> = {
  [K in F]: { family: K; variant: (typeof PETS)[K]['variants'][number] };
}[F];

export type Pet = PetOf<PetFamily>;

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

const familyOf = (provider: string | undefined) => {
  const mark = provider && providerMarkName(provider);

  return objectKeys(PETS).find((name) => PETS[name].marks.some((each) => each === mark));
};

const petOf = <F extends PetFamily>(family: F, hash: number): PetOf<F> | undefined => {
  const variants: readonly (typeof PETS)[F]['variants'][number][] = PETS[family].variants;
  const variant = variants[hash % variants.length];

  return variant === undefined ? undefined : { family, variant };
};

export const petFor = (provider: string | undefined, key: string): Pet | undefined => {
  const family = familyOf(provider);

  if (!family) return undefined;

  let hash = 2_166_136_261;

  for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16_777_619);

  return petOf(family, hash >>> 0);
};
