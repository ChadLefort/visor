import type { FC } from 'react';

import clawdBuilderStill from './assets/clawd-builder-still.png';
import clawdBuilderGif from './assets/clawd-builder.gif';
import clawdCheeringStill from './assets/clawd-cheering-still.png';
import clawdCheeringGif from './assets/clawd-cheering.gif';
import clawdCoffeeStill from './assets/clawd-coffee-still.png';
import clawdCoffeeGif from './assets/clawd-coffee.gif';
import clawdDetectiveStill from './assets/clawd-detective-still.png';
import clawdDetectiveGif from './assets/clawd-detective.gif';
import clawdThinkingStill from './assets/clawd-thinking-still.png';
import clawdThinkingGif from './assets/clawd-thinking.gif';
import clawdTypingStill from './assets/clawd-typing-still.png';
import clawdTypingGif from './assets/clawd-typing.gif';
import clawdWalkingStill from './assets/clawd-walking-still.png';
import clawdWalkingGif from './assets/clawd-walking.gif';
import clawdWizardStill from './assets/clawd-wizard-still.png';
import clawdWizardGif from './assets/clawd-wizard.gif';
import codexCheeringStill from './assets/codex-cheering-still.png';
import codexCheeringGif from './assets/codex-cheering.gif';
import codexThinkingStill from './assets/codex-thinking-still.png';
import codexThinkingGif from './assets/codex-thinking.gif';
import codexTypingStill from './assets/codex-typing-still.png';
import codexTypingGif from './assets/codex-typing.gif';
import codexWalkingStill from './assets/codex-walking-still.png';
import codexWalkingGif from './assets/codex-walking.gif';
import codexWavingStill from './assets/codex-waving-still.png';
import codexWavingGif from './assets/codex-waving.gif';
import copilotFlyingStill from './assets/copilot-flying-still.png';
import copilotFlyingGif from './assets/copilot-flying.gif';
import { type Pet, petTitle } from './pick';
import './assets/pets.css';

type Art = [animated: string, still: string];

const ART: { [F in Pet['family']]: Record<Extract<Pet, { family: F }>['variant'], Art> } = {
  claude: {
    typing: [clawdTypingGif, clawdTypingStill],
    coffee: [clawdCoffeeGif, clawdCoffeeStill],
    thinking: [clawdThinkingGif, clawdThinkingStill],
    walking: [clawdWalkingGif, clawdWalkingStill],
    cheering: [clawdCheeringGif, clawdCheeringStill],
    wizard: [clawdWizardGif, clawdWizardStill],
    builder: [clawdBuilderGif, clawdBuilderStill],
    detective: [clawdDetectiveGif, clawdDetectiveStill],
  },
  codex: {
    typing: [codexTypingGif, codexTypingStill],
    thinking: [codexThinkingGif, codexThinkingStill],
    walking: [codexWalkingGif, codexWalkingStill],
    waving: [codexWavingGif, codexWavingStill],
    cheering: [codexCheeringGif, codexCheeringStill],
  },
  copilot: {
    flying: [copilotFlyingGif, copilotFlyingStill],
  },
};

type WorkingPetProps = { pet: Pet; label: string };

/** A working conversation's animated pet, still when the owner asks for less motion. */
export const WorkingPet: FC<WorkingPetProps> = ({ pet, label }) => {
  const [animated, still] = (ART[pet.family] as Record<string, Art>)[pet.variant] as Art;

  return (
    <picture className="working-pet" data-family={pet.family} title={petTitle(pet)}>
      <source srcSet={still} media="(prefers-reduced-motion: reduce)" />
      <img src={animated} alt={label} width={22} height={22} />
    </picture>
  );
};
